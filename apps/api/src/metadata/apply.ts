/** Leitura e escrita do catálogo pelo motor. Tudo aqui roda dentro de uma transação já travada. */
import { lockCatalog } from '@nexora/catalog';
import { Prisma, type ArtworkType, type PrismaClient } from '@nexora/database';
import { extractEpisodeTitle } from '@nexora/media';
import { ENGINE_PROVIDERS, normalizeSearchText, slugify, type EngineProviderId } from '@nexora/shared';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { sameValue, type FieldValue, type Fields } from '../tmdb/fields';
import { lockTmdb } from '../tmdb/state';
import { isEngineImagePath } from './images';
import {
  blank,
  enginePayload,
  isEngineProvider,
  revertRow,
  type EnginePayload,
  type FieldChange,
  type RowValues,
} from './plan';
import type { ProviderCredit } from './types';

export type Tx = Prisma.TransactionClient;
export type Owner = { mediaItemId: string } | { seasonId: string } | { episodeId: string } | { personId: string };

export const HISTORY_LIMIT = 20;
export const MAX_CREDITS = 30;

const files = { files: { select: { relativePath: true, originalFilename: true } } } as const;

const include = {
  library: { select: { type: true } },
  movie: true,
  genres: { include: { genre: true } },
  externalMetadata: true,
  metadataFields: true,
  artwork: true,
  versions: { select: files },
  series: {
    include: {
      seasons: {
        orderBy: { number: 'asc' },
        include: {
          artwork: true,
          episodes: { orderBy: { number: 'asc' }, include: { artwork: true, versions: { select: files } } },
        },
      },
    },
  },
} satisfies Prisma.MediaItemInclude;

export type Item = Prisma.MediaItemGetPayload<{ include: typeof include }>;
export type Season = NonNullable<Item['series']>['seasons'][number];
export type Episode = Season['episodes'][number];

export const loadItem = (db: Tx | PrismaClient, id: string): Promise<Item | null> =>
  db.mediaItem.findUnique({ where: { id }, include });

export const fileNames = (versions: readonly { files: { relativePath: string; originalFilename: string | null }[] }[]) =>
  versions.flatMap((version) =>
    version.files.map((file) => file.originalFilename ?? path.posix.basename(file.relativePath)),
  );

export const itemFileNames = (item: Item) =>
  fileNames([...item.versions, ...(item.series?.seasons ?? []).flatMap((s) => s.episodes.flatMap((e) => e.versions))]);

/** O título saiu do nome de todos os arquivos do episódio? */
export function titleFromFiles(episode: Episode): boolean {
  const names = fileNames(episode.versions);
  return names.length > 0 && names.every((name) => extractEpisodeTitle(name) === episode.title);
}

export const day = (value: Date | null | undefined) => value?.toISOString().slice(0, 10) ?? null;
export const toDate = (value: unknown) => (typeof value === 'string' ? new Date(value) : null);

/** Trava a obra (informações externas e catálogo, nesta ordem) e executa. */
export function locked<T>(
  prisma: PrismaClient,
  itemId: string,
  libraryId: string,
  run: (tx: Tx) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await lockTmdb(tx, itemId);
      await lockCatalog(tx, libraryId);
      return run(tx);
    },
    { maxWait: 15_000, timeout: 120_000 },
  );
}

// ---------------------------------------------------------------- linhas do motor

export interface EngineRow {
  provider: EngineProviderId;
  externalId: string;
  fetchedAt: Date;
  payload: EnginePayload;
}

export const engineRows = (item: Pick<Item, 'externalMetadata'>): EngineRow[] =>
  item.externalMetadata.flatMap((row) =>
    isEngineProvider(row.provider)
      ? [
          {
            provider: row.provider,
            externalId: row.externalId,
            fetchedAt: row.fetchedAt,
            payload: enginePayload((row.payload ?? {}) as unknown as Partial<EnginePayload>),
          },
        ]
      : [],
  );

export const primaryRow = (item: Pick<Item, 'externalMetadata'>): EngineRow | undefined =>
  engineRows(item).find((row) => row.payload.role === 'primary');

export async function saveRow(
  tx: Tx,
  mediaItemId: string,
  provider: EngineProviderId,
  externalId: string,
  payload: EnginePayload,
  fetchedAt: Date,
): Promise<void> {
  const data = { externalId, fetchedAt, payload: payload as unknown as Prisma.InputJsonValue };
  await tx.externalMetadata.upsert({
    where: { mediaItemId_provider: { mediaItemId, provider } },
    create: { mediaItemId, provider, ...data },
    update: data,
  });
}

export async function removeRows(tx: Tx, mediaItemId: string, providers: EngineProviderId[]): Promise<void> {
  if (providers.length) await tx.externalMetadata.deleteMany({ where: { mediaItemId, provider: { in: providers } } });
}

// ---------------------------------------------------------------- campos da obra

export const itemValues = (item: Item): Fields => ({
  title: item.title,
  originalTitle: item.originalTitle,
  year: item.year,
  overview: item.overview,
  contentRating: item.contentRating,
  runtimeMinutes: item.runtimeMinutes,
  genres: item.genres.map((entry) => entry.genre.name),
  studios: item.studios,
  countries: item.countries,
  ...(item.type === 'SERIES'
    ? { firstAirDate: day(item.series?.firstAirDate), status: item.series?.status ?? null }
    : { releaseDate: day(item.movie?.releaseDate), tagline: item.movie?.tagline ?? null }),
});

/** Cria os gêneros que faltam e devolve os nomes como estão no catálogo. */
export async function ensureGenres(tx: Tx, names: string[]): Promise<string[]> {
  const bySlug = new Map(names.map((name) => [slugify(name), name]));
  bySlug.delete('');
  if (!bySlug.size) return [];
  const data = [...bySlug].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.slug.localeCompare(b.slug));
  await tx.genre.createMany({ data, skipDuplicates: true });
  const rows = await tx.genre.findMany({ where: { slug: { in: [...bySlug.keys()] } } });
  return rows.map((row) => row.name);
}

/** Todos os nomes antigos continuam encontrando a obra. */
export function itemAliases(item: Item, title: string): string[] {
  const stored = item.externalMetadata.flatMap((row) => {
    const value = (row.payload as { aliases?: unknown } | null)?.aliases;
    return Array.isArray(value) ? value.filter((alias): alias is string => typeof alias === 'string') : [];
  });
  const own = normalizeSearchText(title);
  return [...new Set([...stored, item.sortTitle, normalizeSearchText(item.title)])]
    .filter((alias) => alias && alias !== own)
    .slice(-20);
}

/** Grava só os campos informados. */
export async function writeItem(tx: Tx, item: Item, changes: Fields, aliases: string[]): Promise<void> {
  const names = Object.keys(changes);
  if (!names.length) return;
  const has = (name: string) => name in changes;
  const data: Prisma.MediaItemUpdateInput = {};
  for (const name of ['originalTitle', 'overview', 'contentRating'] as const) {
    if (has(name)) data[name] = changes[name] as string | null;
  }
  for (const name of ['year', 'runtimeMinutes'] as const) {
    if (has(name)) data[name] = changes[name] as number | null;
  }
  for (const name of ['studios', 'countries'] as const) {
    if (has(name)) data[name] = (changes[name] as string[] | null) ?? [];
  }
  if (has('title') || has('originalTitle')) {
    const title = (has('title') ? changes.title : item.title) as string;
    const original = (has('originalTitle') ? changes.originalTitle : item.originalTitle) as string | null;
    data.title = title;
    data.sortTitle = normalizeSearchText(title);
    data.searchText = normalizeSearchText(`${title} ${original ?? ''} ${aliases.join(' ')}`);
  }
  if (Object.keys(data).length) await tx.mediaItem.update({ where: { id: item.id }, data });

  if (item.type === 'SERIES') {
    const series: Prisma.SeriesUpdateInput = {};
    if (has('firstAirDate')) series.firstAirDate = toDate(changes.firstAirDate);
    if (has('status')) series.status = changes.status as string | null;
    if (item.series && Object.keys(series).length) {
      await tx.series.update({ where: { mediaItemId: item.id }, data: series });
    }
  } else if (has('releaseDate') || has('tagline')) {
    const movie = {
      releaseDate: has('releaseDate') ? toDate(changes.releaseDate) : (item.movie?.releaseDate ?? null),
      tagline: has('tagline') ? (changes.tagline as string | null) : (item.movie?.tagline ?? null),
    };
    await tx.movie.upsert({ where: { mediaItemId: item.id }, create: { mediaItemId: item.id, ...movie }, update: movie });
  }

  if (has('genres')) {
    const genres = await ensureGenres(tx, (changes.genres as string[] | null) ?? []);
    const rows = await tx.genre.findMany({ where: { slug: { in: genres.map(slugify) } } });
    await tx.mediaItemGenre.deleteMany({ where: { mediaItemId: item.id } });
    await tx.mediaItemGenre.createMany({
      data: rows.map((genre) => ({ mediaItemId: item.id, genreId: genre.id })),
      skipDuplicates: true,
    });
  }
}

const json = (value: unknown) =>
  value === null || value === undefined ? Prisma.DbNull : (value as Prisma.InputJsonValue);

export async function writeLedger(
  tx: Tx,
  mediaItemId: string,
  changes: readonly FieldChange[],
  confidence: number | null,
): Promise<void> {
  for (const change of changes) {
    const data = { value: json(change.value), source: change.source, externalId: change.externalId, confidence };
    await tx.metadataField.upsert({
      where: { mediaItemId_field: { mediaItemId, field: change.field } },
      // O valor original é o de antes da primeira gravação.
      create: { mediaItemId, field: change.field, originalValue: json(change.previous), ...data },
      update: data,
    });
  }
}

// ---------------------------------------------------------------- artes e créditos

export async function setArtwork(tx: Tx, owner: Owner, type: ArtworkType, localPath: string): Promise<void> {
  const rows = await tx.artwork.findMany({
    where: { ...owner, type },
    select: { id: true, localPath: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const kept = rows.find((row) => row.localPath === localPath);
  const stale = rows.filter((row) => row !== kept && isEngineImagePath(row.localPath)).map((row) => row.id);
  if (stale.length) await tx.artwork.deleteMany({ where: { id: { in: stale } } });
  if (!kept) await tx.artwork.create({ data: { ...owner, type, localPath, isPrimary: true } });
}

const personKey = (provider: EngineProviderId, credit: ProviderCredit) => `${provider}:${credit.externalId}`;

export const removeOrphanPeople = (tx: Tx) =>
  tx.person.deleteMany({
    where: {
      OR: ENGINE_PROVIDERS.map((provider) => ({ externalId: { startsWith: `${provider}:` } })),
      credits: { none: {} },
    },
  });

export async function writeCredits(
  tx: Tx,
  mediaItemId: string,
  provider: EngineProviderId,
  credits: readonly ProviderCredit[],
  photos: Map<string, string>,
  { replace, start }: { replace: boolean; start: number },
): Promise<number> {
  if (!credits.length) return 0;
  const own = { mediaItemId, person: { externalId: { startsWith: `${provider}:` } } };
  if (!replace && (await tx.credit.count({ where: own }))) return 0;
  await tx.credit.deleteMany({ where: own });
  // Mesma ordem em todos os jobs, para duas obras com o mesmo elenco não travarem uma à outra.
  const people = [...new Map(credits.map((c) => [personKey(provider, c), c.name]))].sort(([a], [b]) =>
    a.localeCompare(b),
  );
  await tx.person.createMany({ data: people.map(([externalId, name]) => ({ externalId, name })), skipDuplicates: true });
  const rows = await tx.person.findMany({ where: { externalId: { in: people.map(([id]) => id) } } });
  const ids = new Map(rows.map((row) => [row.externalId, row.id]));
  await tx.credit.createMany({
    data: credits.map((credit, index) => ({
      mediaItemId,
      personId: ids.get(personKey(provider, credit))!,
      role: credit.role === 'CREATOR' ? ('WRITER' as const) : credit.role,
      characterName: credit.character,
      position: start + index,
    })),
  });
  for (const credit of credits) {
    const photo = photos.get(personKey(provider, credit));
    if (photo) await setArtwork(tx, { personId: ids.get(personKey(provider, credit))! }, 'PROFILE', photo);
  }
  return credits.length;
}

// ---------------------------------------------------------------- reversão

export const seasonValues = (season: Season): RowValues => ({ title: season.title, overview: season.overview });

export const episodeValues = (episode: Episode): RowValues => ({
  title: episode.title,
  originalTitle: episode.originalTitle,
  overview: episode.overview,
  airDate: day(episode.airDate),
  runtimeMinutes: episode.runtimeMinutes,
  absoluteNumber: episode.absoluteNumber,
  filler: episode.filler,
  recap: episode.recap,
  special: episode.special,
  rating: episode.rating,
  ratingSource: episode.ratingSource,
});

export async function writeSeason(tx: Tx, id: string, changes: RowValues): Promise<void> {
  if (Object.keys(changes).length) await tx.season.update({ where: { id }, data: changes as Prisma.SeasonUpdateInput });
}

export async function writeEpisode(tx: Tx, id: string, changes: RowValues): Promise<void> {
  if (!Object.keys(changes).length) return;
  const data = { ...changes } as Record<string, unknown>;
  if ('airDate' in data) data.airDate = toDate(data.airDate);
  await tx.episode.update({ where: { id }, data: data as Prisma.EpisodeUpdateInput });
}

const ownerIds = (item: Item) => {
  const seasons = item.series?.seasons ?? [];
  return {
    seasons: seasons.map((season) => season.id),
    episodes: seasons.flatMap((season) => season.episodes.map((episode) => episode.id)),
  };
};

const artworksOf = (item: Item) => [
  ...item.artwork,
  ...(item.series?.seasons ?? []).flatMap((season) => [
    ...season.artwork,
    ...season.episodes.flatMap((episode) => episode.artwork),
  ]),
];

/**
 * Desfaz o que o motor gravou: `work` cuida da obra (campos, capa, elenco) e `episodes`, das
 * temporadas e episódios. O que foi editado depois permanece.
 */
export async function revertEngine(
  tx: Tx,
  item: Item,
  payload: EnginePayload,
  scope: { work: boolean; episodes: boolean },
): Promise<void> {
  if (scope.work) {
    const current = itemValues(item);
    const changes: Fields = {};
    for (const row of item.metadataFields) {
      if (!isEngineProvider(row.source)) continue;
      const where = { mediaItemId_field: { mediaItemId: item.id, field: row.field } };
      if (row.field in current && sameValue(current[row.field], row.value as FieldValue)) {
        changes[row.field] = (row.originalValue as FieldValue) ?? blank(row.field);
        await tx.metadataField.delete({ where });
      } else {
        await tx.metadataField.update({ where, data: { source: 'manual' } });
      }
    }
    // O título nunca fica vazio.
    if ('title' in changes && !changes.title) delete changes.title;
    await writeItem(tx, item, changes, itemAliases(item, (changes.title as string) ?? item.title));
    await tx.credit.deleteMany({
      where: {
        mediaItemId: item.id,
        person: { OR: ENGINE_PROVIDERS.map((provider) => ({ externalId: { startsWith: `${provider}:` } })) },
      },
    });
    await removeOrphanPeople(tx);
  }
  if (scope.episodes) {
    for (const season of item.series?.seasons ?? []) {
      await writeSeason(tx, season.id, revertRow(seasonValues(season), payload.reverts.seasons[season.id]));
      for (const episode of season.episodes) {
        await writeEpisode(tx, episode.id, revertRow(episodeValues(episode), payload.reverts.episodes[episode.id]));
      }
    }
  }
  const stale = artworksOf(item)
    .filter((row) => (row.mediaItemId ? scope.work : scope.episodes) && isEngineImagePath(row.localPath))
    .map((row) => row.id);
  if (stale.length) await tx.artwork.deleteMany({ where: { id: { in: stale } } });
}

// ---------------------------------------------------------------- histórico

interface ArtworkSnapshot {
  id: string;
  type: ArtworkType;
  localPath: string | null;
  remoteUrl: string | null;
  language: string | null;
  isPrimary: boolean;
  mediaItemId: string | null;
  seasonId: string | null;
  episodeId: string | null;
}

export interface HistorySnapshot {
  item: Fields;
  seasons: Record<string, RowValues>;
  episodes: Record<string, RowValues>;
  artwork: ArtworkSnapshot[];
}

export function takeSnapshot(item: Item): HistorySnapshot {
  const seasons = item.series?.seasons ?? [];
  return {
    item: itemValues(item),
    seasons: Object.fromEntries(seasons.map((season) => [season.id, seasonValues(season)])),
    episodes: Object.fromEntries(seasons.flatMap((s) => s.episodes.map((e) => [e.id, episodeValues(e)]))),
    artwork: artworksOf(item).map(({ id, type, localPath, remoteUrl, language, isPrimary, mediaItemId, seasonId, episodeId }) => ({
      id,
      type,
      localPath,
      remoteUrl,
      language,
      isPrimary,
      mediaItemId,
      seasonId,
      episodeId,
    })),
  };
}

export async function writeHistory(
  tx: Tx,
  item: Item,
  entry: { action: string; provider: string | null; reason: string },
): Promise<void> {
  await tx.metadataHistory.create({
    data: { mediaItemId: item.id, ...entry, snapshot: takeSnapshot(item) as unknown as Prisma.InputJsonValue },
  });
  const excess = await tx.metadataHistory.findMany({
    where: { mediaItemId: item.id },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: HISTORY_LIMIT,
    select: { id: true },
  });
  if (excess.length) await tx.metadataHistory.deleteMany({ where: { id: { in: excess.map((row) => row.id) } } });
}

const fileExists = (cacheDir: string, localPath: string) => {
  const root = path.resolve(cacheDir);
  const target = path.resolve(root, localPath);
  if (!target.startsWith(root + path.sep)) return Promise.resolve(false);
  return stat(target).then(
    (info) => info.isFile(),
    () => false,
  );
};

export async function restoreSnapshot(tx: Tx, item: Item, snapshot: HistorySnapshot, cacheDir: string): Promise<void> {
  const current = itemValues(item);
  const changes: Fields = {};
  for (const [name, value] of Object.entries(snapshot.item)) {
    if (name in current && !item.lockedFields.includes(name) && !sameValue(current[name], value)) changes[name] = value;
  }
  if ('title' in changes && !changes.title) delete changes.title;
  await writeItem(tx, item, changes, itemAliases(item, (changes.title as string) ?? item.title));
  for (const [field, value] of Object.entries(changes)) {
    await tx.metadataField.upsert({
      where: { mediaItemId_field: { mediaItemId: item.id, field } },
      create: { mediaItemId: item.id, field, value: json(value), originalValue: json(current[field]), source: 'manual' },
      // Restaurado pelo usuário: novas identificações não sobrescrevem.
      update: { value: json(value), source: 'manual', externalId: null, confidence: null },
    });
  }

  const differing = (now: RowValues, before: RowValues) =>
    Object.fromEntries(Object.entries(before).filter(([name, value]) => name in now && now[name] !== value));
  for (const season of item.series?.seasons ?? []) {
    const before = snapshot.seasons[season.id];
    if (before) await writeSeason(tx, season.id, differing(seasonValues(season), before));
    for (const episode of season.episodes) {
      const previous = snapshot.episodes[episode.id];
      if (previous) await writeEpisode(tx, episode.id, differing(episodeValues(episode), previous));
    }
  }

  const owners = ownerIds(item);
  const present = artworksOf(item);
  const wanted = new Set(snapshot.artwork.map((row) => row.id));
  // Miniaturas geradas depois do registro ficam, para não se perderem.
  const stale = present.filter((row) => !wanted.has(row.id) && !row.localPath?.startsWith('thumbnails/'));
  if (stale.length) await tx.artwork.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } });
  const kept = new Set(present.map((row) => row.id));
  const missing: ArtworkSnapshot[] = [];
  for (const row of snapshot.artwork) {
    const owned =
      row.mediaItemId === item.id ||
      (row.seasonId !== null && owners.seasons.includes(row.seasonId)) ||
      (row.episodeId !== null && owners.episodes.includes(row.episodeId));
    if (kept.has(row.id) || !owned) continue;
    if (row.remoteUrl || (row.localPath && (await fileExists(cacheDir, row.localPath)))) missing.push(row);
  }
  if (missing.length) await tx.artwork.createMany({ data: missing, skipDuplicates: true });
}
