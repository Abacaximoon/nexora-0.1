import { lockCatalog, TMDB } from '@nexora/catalog';
import type { ArtworkType, Prisma, PrismaClient } from '@nexora/database';
import { extractEpisodeTitle } from '@nexora/media';
import { normalizeSearchText, slugify, type MetadataProvider, type TmdbOutcome } from '@nexora/shared';
import path from 'node:path';
import { kindOf, type RemoteCredit, type RemoteEpisode, type RemoteSeason, type RemoteWork } from './details';
import { applyFields, revertFields, type ApplyOptions, type Fields, type Snapshot } from './fields';
import { looksPersonal } from './match';
import type { ImageRole, MetadataSource } from './source';
import { asJson, heldElsewhere, linkOf, lockTmdb, readPayload, type MetadataRow, type TmdbPayload } from './state';

type Tx = Prisma.TransactionClient;
type Owner = { mediaItemId: string } | { seasonId: string } | { episodeId: string } | { personId: string };

const include = {
  library: { select: { type: true } },
  movie: true,
  genres: { include: { genre: true } },
  // Todos os fornecedores: um não escreve sobre o que é do outro.
  externalMetadata: true,
  series: {
    include: {
      seasons: {
        include: {
          episodes: {
            include: { versions: { select: { files: { select: { relativePath: true, originalFilename: true } } } } },
          },
        },
      },
    },
  },
} satisfies Prisma.MediaItemInclude;

type Item = Prisma.MediaItemGetPayload<{ include: typeof include }>;
type Episode = NonNullable<Item['series']>['seasons'][number]['episodes'][number];

const load = (db: Tx, id: string) => db.mediaItem.findUnique({ where: { id }, include });

const rowOf = (item: Item, provider: MetadataProvider) =>
  item.externalMetadata.find((row) => row.provider === provider);

const day = (value: Date | null | undefined) => value?.toISOString().slice(0, 10) ?? null;
const date = (value: unknown) => (typeof value === 'string' ? new Date(value) : null);

const PRIVATE_TYPES = ['PERSONAL', 'COURSE', 'OTHER'];

/** Pode ser enviado ao TMDB sem o usuário pedir? Gravações pessoais e cursos, não. */
export function eligible(item: { type: string; title: string; library: { type: string } }): boolean {
  return (
    !PRIVATE_TYPES.includes(item.type) &&
    !['PERSONAL', 'COURSE'].includes(item.library.type) &&
    !looksPersonal(item.title)
  );
}

const fingerprint = (row: MetadataRow | undefined) => {
  const { status, requested } = readPayload(row);
  return JSON.stringify([row?.externalId ?? '', status, requested]);
};

const itemValues = (item: Item): Fields => ({
  title: item.title,
  originalTitle: item.originalTitle,
  year: item.year,
  overview: item.overview,
  contentRating: item.contentRating,
  genres: item.genres.map((entry) => entry.genre.name),
  ...(item.type === 'SERIES'
    ? { firstAirDate: day(item.series?.firstAirDate) }
    : { releaseDate: day(item.movie?.releaseDate), tagline: item.movie?.tagline ?? null }),
});

async function writeItem(tx: Tx, item: Item, values: Fields, aliases: string[]): Promise<void> {
  const title = values.title as string;
  const originalTitle = values.originalTitle as string | null;
  await tx.mediaItem.update({
    where: { id: item.id },
    data: {
      title,
      originalTitle,
      year: values.year as number | null,
      overview: values.overview as string | null,
      contentRating: values.contentRating as string | null,
      sortTitle: normalizeSearchText(title),
      // O título antigo continua encontrando a obra.
      searchText: normalizeSearchText(`${title} ${originalTitle ?? ''} ${aliases.join(' ')}`),
    },
  });
  if (item.type === 'SERIES' && item.series) {
    await tx.series.update({ where: { mediaItemId: item.id }, data: { firstAirDate: date(values.firstAirDate) } });
  } else if (item.type !== 'SERIES') {
    const data = { releaseDate: date(values.releaseDate), tagline: (values.tagline as string | null) ?? null };
    if (item.movie || data.releaseDate || data.tagline) {
      await tx.movie.upsert({ where: { mediaItemId: item.id }, create: { mediaItemId: item.id, ...data }, update: data });
    }
  }
  const names = values.genres as string[];
  const rows = await tx.genre.findMany({ where: { slug: { in: names.map(slugify) } } });
  await tx.mediaItemGenre.deleteMany({ where: { mediaItemId: item.id } });
  await tx.mediaItemGenre.createMany({
    data: rows.map((genre) => ({ mediaItemId: item.id, genreId: genre.id })),
    skipDuplicates: true,
  });
}

/** Cria os gêneros que faltam e devolve os nomes como estão no catálogo. */
async function ensureGenres(tx: Tx, names: string[]): Promise<string[]> {
  const bySlug = new Map(names.map((name) => [slugify(name), name]));
  bySlug.delete('');
  const data = [...bySlug].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.slug.localeCompare(b.slug));
  await tx.genre.createMany({ data, skipDuplicates: true });
  const rows = await tx.genre.findMany({ where: { slug: { in: [...bySlug.keys()] } } });
  return rows.map((row) => row.name);
}

/**
 * Troca só a imagem vinda deste fornecedor; a tirada do vídeo fica como reserva. A mesma imagem mantém o ID:
 * a URL é cacheada como imutável e fotos de elenco são compartilhadas entre obras. Imagem diferente
 * tem outro nome de arquivo e ganha um ID (e uma URL) novo.
 */
async function setImage(
  tx: Tx,
  provider: MetadataProvider,
  owner: Owner,
  type: ArtworkType,
  localPath: string | null,
): Promise<void> {
  // A pasta do cache tem o nome do fornecedor.
  const rows = await tx.artwork.findMany({
    where: { ...owner, type, localPath: { startsWith: `${provider}/` } },
    select: { id: true, localPath: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const kept = rows.find((row) => row.localPath === localPath);
  const stale = rows.filter((row) => row !== kept).map((row) => row.id);
  if (stale.length) await tx.artwork.deleteMany({ where: { id: { in: stale } } });
  if (localPath && !kept) await tx.artwork.create({ data: { ...owner, type, localPath, isPrimary: true } });
}

async function removeCredits(tx: Tx, provider: MetadataProvider, mediaItemId: string): Promise<void> {
  await tx.credit.deleteMany({ where: { mediaItemId, person: { externalId: { startsWith: `${provider}:` } } } });
}

const removeOrphanPeople = (tx: Tx, provider: MetadataProvider) =>
  tx.person.deleteMany({ where: { externalId: { startsWith: `${provider}:` }, credits: { none: {} } } });

async function writeCredits(
  tx: Tx,
  provider: MetadataProvider,
  mediaItemId: string,
  cast: RemoteCredit[],
  profiles: Map<number, string>,
) {
  const externalId = (credit: RemoteCredit) => `${provider}:${credit.id}`;
  await removeCredits(tx, provider, mediaItemId);
  // Mesma ordem em todos os jobs: duas obras com o mesmo elenco não travam uma à outra.
  const people = [...new Map(cast.map((c) => [externalId(c), c.name]))].sort(([a], [b]) => a.localeCompare(b));
  await tx.person.createMany({
    data: people.map(([id, name]) => ({ externalId: id, name })),
    skipDuplicates: true,
  });
  const rows = await tx.person.findMany({ where: { externalId: { in: people.map(([id]) => id) } } });
  const ids = new Map(rows.map((row) => [row.externalId, row.id]));
  await tx.credit.createMany({
    data: cast.map((credit, position) => ({
      mediaItemId,
      personId: ids.get(externalId(credit))!,
      role: credit.role,
      characterName: credit.character,
      position,
    })),
  });
  for (const credit of cast) {
    const image = profiles.get(credit.id);
    if (image) await setImage(tx, provider, { personId: ids.get(externalId(credit))! }, 'PROFILE', image);
  }
}

/** Título que veio do nome do arquivo pode ser substituído pelo do TMDB. */
function titleFromFile(episode: Episode, title: unknown): boolean {
  return episode.versions.some((version) =>
    version.files.some(
      (file) => extractEpisodeTitle(file.originalFilename ?? path.posix.basename(file.relativePath)) === title,
    ),
  );
}

interface Images {
  poster: string | null | undefined;
  backdrop: string | null | undefined;
  seasons: Map<number, string | null | undefined>;
  stills: Map<string, string | null | undefined>;
  profiles: Map<number, string>;
}

/** Quem só preenche o vazio troca apenas o que identifica a obra, e só num vínculo escolhido. */
const applyMode = (source: MetadataSource, manual: boolean): Pick<ApplyOptions, 'manual' | 'replace'> =>
  source.fillOnly ? { manual: false, replace: manual ? ['year', 'firstAirDate'] : [] } : { manual };

/** Arquivos com numeração absoluta entram como temporada 1: acha o enésimo episódio regular. */
function absoluteEpisode(seasons: Map<number, RemoteSeason>, number: number): RemoteEpisode | undefined {
  const ordered = [...seasons]
    .filter(([season]) => season > 0)
    .sort(([a], [b]) => a - b)
    .flatMap(([, season]) => [...season.episodes].sort(([a], [b]) => a - b).map(([, episode]) => episode));
  return ordered[number - 1];
}

export class Enricher {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly source: MetadataSource,
  ) {}

  /**
   * Aplica o vínculo pedido ou existente, ou procura um. `retry` tenta de novo o que antes não teve
   * correspondência; o que o usuário desvinculou só volta se ele pedir.
   */
  async run(itemId: string, { retry = false } = {}): Promise<TmdbOutcome> {
    const item = await load(this.prisma, itemId);
    if (!item) return 'skipped';
    const { provider } = this.source;
    // Filmes nunca são enviados ao TVmaze.
    if (provider === 'tvmaze' && item.type !== 'SERIES') return 'skipped';
    // Vinculada a outro fornecedor: os identificadores e os textos são dele.
    if (heldElsewhere(item.externalMetadata, provider)) return 'skipped';
    const row = rowOf(item, provider);
    const payload = readPayload(row);
    const { status } = payload;
    if (status === 'UNLINKED' || (!retry && (status === 'NOT_FOUND' || status === 'AMBIGUOUS'))) return 'skipped';
    const version = fingerprint(row);
    const manual = payload.requested !== null || payload.manual;

    let link = linkOf(payload.requested ?? row?.externalId);
    if (!link) {
      // Pedido explícito (PENDING) vale mesmo para o que não seria enviado sozinho.
      if (status !== 'PENDING' && !eligible(item)) return 'skipped';
      const kind = kindOf(item.type);
      const match = await this.source.findMatch(kind, item.title, item.year);
      if (match.status !== 'MATCHED') {
        await this.saveUnmatched(item, version, match.status);
        return match.status === 'AMBIGUOUS' ? 'ambiguous' : 'notFound';
      }
      link = { kind, id: match.id };
    }

    const numbers = (item.series?.seasons ?? []).map((season) => season.number);
    const { work, seasons } = await this.source.fetch(link.kind, link.id, numbers, payload.requested !== null);
    const images = await this.download(item, work, seasons);
    const value = `${link.kind}:${link.id}`;
    const written = await this.write(item, version, { value, manual, work, seasons, images });
    return written ? 'matched' : 'skipped';
  }

  /** undefined: não baixou (mantém a anterior). null: o fornecedor não tem imagem. */
  private async image(role: ImageRole, source: string | null | undefined): Promise<string | null | undefined> {
    return source ? this.source.image(role, source) : null;
  }

  private episodeOf(seasons: Map<number, RemoteSeason>, season: number, episode: Episode): RemoteEpisode | undefined {
    const direct = seasons.get(season)?.episodes.get(episode.number);
    if (direct || !this.source.fillOnly || season !== 1 || !episode.absoluteNumber) return direct;
    return absoluteEpisode(seasons, episode.absoluteNumber);
  }

  private async download(item: Item, work: RemoteWork, seasons: Map<number, RemoteSeason>): Promise<Images> {
    const images: Images = {
      poster: await this.image('poster', work.posterPath),
      backdrop: await this.image('backdrop', work.backdropPath),
      seasons: new Map(),
      stills: new Map(),
      profiles: new Map(),
    };
    for (const season of item.series?.seasons ?? []) {
      const remote = seasons.get(season.number);
      const poster = remote?.posterPath ?? work.seasonPosters.get(season.number);
      images.seasons.set(season.number, await this.image('season', poster));
      for (const episode of season.episodes) {
        const still = this.episodeOf(seasons, season.number, episode)?.stillPath;
        images.stills.set(episode.id, await this.image('still', still));
      }
    }
    for (const credit of work.cast) {
      const profile = await this.image('profile', credit.profilePath);
      if (profile) images.profiles.set(credit.id, profile);
    }
    return images;
  }

  /** Grava só se o vínculo não mudou enquanto a rede era consultada. */
  private async transaction(
    item: Item,
    version: string,
    run: (tx: Tx, current: Item, payload: TmdbPayload) => Promise<void>,
  ): Promise<boolean> {
    const { provider } = this.source;
    return this.prisma.$transaction(
      async (tx) => {
        await lockTmdb(tx, item.id);
        await lockCatalog(tx, item.libraryId);
        const current = await load(tx, item.id);
        if (!current || current.libraryId !== item.libraryId) return false;
        const row = rowOf(current, provider);
        // Enquanto a rede era consultada, o usuário pode ter mudado o vínculo ou o fornecedor.
        if (fingerprint(row) !== version || heldElsewhere(current.externalMetadata, provider)) return false;
        await run(tx, current, readPayload(row));
        return true;
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
  }

  private async saveUnmatched(item: Item, version: string, status: 'AMBIGUOUS' | 'NOT_FOUND'): Promise<void> {
    await this.transaction(item, version, async (tx, current, payload) => {
      const next = { ...payload, status, previousStatus: null, requested: null, error: null };
      await save(tx, current.id, this.source.provider, '', next);
    });
  }

  private async write(
    item: Item,
    version: string,
    data: { value: string; manual: boolean; work: RemoteWork; seasons: Map<number, RemoteSeason>; images: Images },
  ): Promise<boolean> {
    const { value, manual, work, seasons, images } = data;
    const { provider, fillOnly } = this.source;
    return this.transaction(item, version, async (tx, current, payload) => {
      const previous = rowOf(current, provider)?.externalId ?? '';
      // Vínculo trocado: nada do registro anterior pode sobrar.
      const relinked = previous !== '' && previous !== value;

      const genres = await ensureGenres(tx, work.fields.genres as string[]);
      const base = revertFields(itemValues(current), payload);
      const mode = applyMode(this.source, manual);
      const fields = applyFields(base, { ...work.fields, genres }, { locked: current.lockedFields, ...mode });
      const title = normalizeSearchText(fields.values.title as string);
      const aliases = [...new Set([...payload.aliases, current.sortTitle, normalizeSearchText(base.title as string)])]
        .filter((alias) => alias && alias !== title)
        .slice(-20);
      await writeItem(tx, current, fields.values, aliases);

      const owner = { mediaItemId: current.id };
      if (images.poster !== undefined || relinked) {
        await setImage(tx, provider, owner, 'POSTER', images.poster ?? null);
      }
      if (images.backdrop !== undefined || relinked) {
        await setImage(tx, provider, owner, 'BACKDROP', images.backdrop ?? null);
      }

      const snapshots: Pick<TmdbPayload, 'seasons' | 'episodes'> = { seasons: {}, episodes: {} };
      for (const season of current.series?.seasons ?? []) {
        const remote = seasons.get(season.number);
        const poster = images.seasons.get(season.number);
        if (poster !== undefined || relinked) {
          await setImage(tx, provider, { seasonId: season.id }, 'POSTER', poster ?? null);
        }
        const values: Fields = { title: season.title, overview: season.overview };
        const next = merge(values, payload.seasons[season.id], remote && { title: remote.title, overview: remote.overview }, relinked);
        if (next.snapshot) snapshots.seasons[season.id] = next.snapshot;
        if (next.values) {
          await tx.season.update({
            where: { id: season.id },
            data: { title: next.values.title as string | null, overview: next.values.overview as string | null },
          });
        }
        for (const episode of season.episodes) {
          const found = this.episodeOf(seasons, season.number, episode);
          const still = images.stills.get(episode.id);
          // Episódio que o fornecedor não tem mantém o que já veio dele, salvo troca de vínculo.
          if ((found && still !== undefined) || relinked) {
            await setImage(tx, provider, { episodeId: episode.id }, 'THUMBNAIL', still ?? null);
          }
          const current: Fields = { title: episode.title, overview: episode.overview, airDate: day(episode.airDate) };
          const result = merge(
            current,
            payload.episodes[episode.id],
            found && { title: found.title, overview: found.overview, airDate: found.airDate },
            relinked,
            // Título tirado do nome do arquivo costuma estar em português: só o TMDB o substitui.
            (values) => (!fillOnly && titleFromFile(episode, values.title) ? ['title'] : []),
          );
          if (result.snapshot) snapshots.episodes[episode.id] = result.snapshot;
          if (result.values) {
            await tx.episode.update({
              where: { id: episode.id },
              data: {
                title: result.values.title as string | null,
                overview: result.values.overview as string | null,
                airDate: date(result.values.airDate),
              },
            });
          }
        }
      }

      await writeCredits(tx, provider, current.id, work.cast, images.profiles);
      await removeOrphanPeople(tx, provider);
      await save(tx, current.id, provider, value, {
        status: 'MATCHED',
        manual,
        previousStatus: null,
        requested: null,
        error: null,
        aliases,
        rating: work.rating,
        url: work.url ?? null,
        original: fields.original,
        applied: fields.applied,
        ...snapshots,
      });
    });
  }
}

/**
 * Temporadas e episódios não têm campos travados: o TMDB só preenche o vazio (e o título vindo do
 * arquivo), desfazendo antes o que ele mesmo gravou.
 */
function merge(
  current: Fields,
  snapshot: Snapshot | undefined,
  remote: Fields | undefined,
  relinked: boolean,
  replace: (base: Fields) => string[] = () => [],
): { values: Fields | null; snapshot: Snapshot | null } {
  // Sem dado novo para o mesmo vínculo, fica tudo como está.
  if (!remote && !relinked) return { values: null, snapshot: snapshot ?? null };
  const base = revertFields(current, snapshot ?? null);
  if (!remote) return { values: base, snapshot: null };
  const result = applyFields(base, remote, { locked: [], manual: false, replace: replace(base) });
  return { values: result.values, snapshot: { original: result.original, applied: result.applied } };
}

async function save(
  tx: Tx,
  mediaItemId: string,
  provider: MetadataProvider,
  value: string,
  payload: TmdbPayload,
): Promise<void> {
  const data = { externalId: value, payload: asJson(payload), fetchedAt: new Date() };
  await tx.externalMetadata.upsert({
    where: { mediaItemId_provider: { mediaItemId, provider } },
    create: { mediaItemId, provider, ...data },
    update: data,
  });
}

/**
 * Remove o que veio do fornecedor e restaura os valores anteriores (edições posteriores ficam).
 * 'UNLINKED': o usuário desfez o vínculo. 'NONE': o cache venceu, e o identificador é guardado.
 */
export async function detach(
  prisma: PrismaClient,
  itemId: string,
  status: 'UNLINKED' | 'NONE',
  provider: MetadataProvider = TMDB,
): Promise<void> {
  const found = await prisma.mediaItem.findUnique({ where: { id: itemId }, select: { libraryId: true } });
  if (!found) return;
  await prisma.$transaction(
    async (tx) => {
      await lockTmdb(tx, itemId);
      await lockCatalog(tx, found.libraryId);
      const item = await load(tx, itemId);
      if (!item) return;
      const row = rowOf(item, provider);
      const payload = readPayload(row);
      if (Object.keys(payload.applied).length) {
        const values = revertFields(itemValues(item), payload);
        values.genres = await ensureGenres(tx, values.genres as string[]);
        await writeItem(tx, item, values, payload.aliases);
      }
      for (const type of ['POSTER', 'BACKDROP'] as const) {
        await setImage(tx, provider, { mediaItemId: itemId }, type, null);
      }
      for (const season of item.series?.seasons ?? []) {
        await setImage(tx, provider, { seasonId: season.id }, 'POSTER', null);
        const snapshot = payload.seasons[season.id];
        if (snapshot) {
          const values = revertFields<Fields>({ title: season.title, overview: season.overview }, snapshot);
          await tx.season.update({
            where: { id: season.id },
            data: { title: values.title as string | null, overview: values.overview as string | null },
          });
        }
        for (const episode of season.episodes) {
          await setImage(tx, provider, { episodeId: episode.id }, 'THUMBNAIL', null);
          const applied = payload.episodes[episode.id];
          if (!applied) continue;
          const values = revertFields<Fields>(
            { title: episode.title, overview: episode.overview, airDate: day(episode.airDate) },
            applied,
          );
          await tx.episode.update({
            where: { id: episode.id },
            data: {
              title: values.title as string | null,
              overview: values.overview as string | null,
              airDate: date(values.airDate),
            },
          });
        }
      }
      await removeCredits(tx, provider, itemId);
      await removeOrphanPeople(tx, provider);
      await save(tx, itemId, provider, status === 'NONE' ? (row?.externalId ?? '') : '', {
        ...payload,
        status,
        manual: status === 'NONE' && payload.manual,
        previousStatus: null,
        requested: null,
        error: null,
        rating: null,
        url: null,
        original: {},
        applied: {},
        episodes: {},
        seasons: {},
      });
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}
