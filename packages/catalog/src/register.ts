import type { Prisma } from '@nexora/database';
import { qualityLabel, type Identity, type ProbeResult } from '@nexora/media';
import { normalizeSearchText } from '@nexora/shared';
import { externalAliases, PROVIDERS, titled } from './metadata';
import { preferredVersionId } from './selection';

type Tx = Prisma.TransactionClient;

export interface ExternalSubtitle {
  /** Relativo ao local de armazenamento, com "/". */
  externalPath: string;
  format: string;
  language: string | null;
}

export interface FileData {
  storageLocationId: string;
  relativePath: string;
  bytes: number;
  modifiedAt: Date;
  probe: ProbeResult;
  checksum?: string | null;
  originalFilename?: string | null;
  versionLabel?: string | null;
  subtitles?: ExternalSubtitle[];
}

export type CatalogIdentity = Identity & { originalTitle?: string | null; overview?: string | null };

export class LibraryMismatchError extends Error {
  constructor() {
    super('Este arquivo já pertence a outra biblioteca.');
  }
}

export interface Registration {
  mediaItemId: string;
  mediaType: string;
  episodeId: string | null;
  versionId: string;
  fileId: string;
}

/** Serializa gravações do catálogo por biblioteca, evitando obras duplicadas. */
export async function lockCatalog(tx: Tx, libraryId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`nexora.catalog:${libraryId}`}))`;
}

const json = (value: unknown) => value as Prisma.InputJsonValue;

const withAliases = {
  externalMetadata: { where: { provider: { in: PROVIDERS } }, select: { payload: true } },
} satisfies Prisma.MediaItemInclude;

async function findOrCreateItem(tx: Tx, libraryId: string, identity: CatalogIdentity, probe: ProbeResult) {
  const type = identity.kind === 'episode' ? 'SERIES' : identity.mediaType;
  const sortTitle = normalizeSearchText(identity.title);
  const merge = identity.kind === 'movie' ? identity.merge : undefined;
  const duration = probe.durationSeconds;
  const candidates =
    merge === 'never'
      ? []
      : merge === 'duration'
        ? // Sem ano, o título não basta: versão real tem a mesma duração (2%, mínimo 2 s).
          duration
          ? await tx.mediaItem.findMany({
              where: {
                libraryId,
                type,
                ...titled(sortTitle),
                versions: {
                  some: {
                    durationSeconds: {
                      gte: duration - Math.max(2, duration * 0.02),
                      lte: duration + Math.max(2, duration * 0.02),
                    },
                  },
                },
              },
              orderBy: { createdAt: 'asc' },
              include: withAliases,
            })
          : []
        : await tx.mediaItem.findMany({
            where: { libraryId, type, ...titled(sortTitle) },
            orderBy: { createdAt: 'asc' },
            include: withAliases,
          });
  // Ano ausente de um lado não impede o reaproveitamento; anos diferentes separam obras.
  const existing =
    candidates.find((item) => item.year === identity.year) ??
    // Ano corrigido pelo fornecedor: o arquivo ainda traz o ano anterior.
    candidates.find(
      (item) => identity.year !== null && externalAliases(item.externalMetadata).originalYear === identity.year,
    ) ??
    candidates.find((item) => identity.year === null || item.year === null);
  if (existing) return existing;

  const minutes = probe.durationSeconds ? Math.max(1, Math.round(probe.durationSeconds / 60)) : null;
  return tx.mediaItem.create({
    data: {
      libraryId,
      type,
      title: identity.title,
      originalTitle: identity.originalTitle,
      sortTitle,
      searchText: normalizeSearchText(`${identity.title} ${identity.originalTitle ?? ''}`),
      year: identity.year,
      overview: identity.kind === 'movie' ? identity.overview : null,
      runtimeMinutes: identity.kind === 'movie' ? minutes : null,
      ...(type === 'SERIES' ? { series: { create: {} } } : {}),
      ...(type === 'MOVIE' ? { movie: { create: {} } } : {}),
    },
  });
}

async function findOrCreateEpisode(
  tx: Tx,
  seriesId: string,
  identity: CatalogIdentity & { kind: 'episode' },
  probe: ProbeResult,
): Promise<string> {
  const season = await tx.season.upsert({
    where: { seriesId_number: { seriesId, number: identity.season } },
    create: { seriesId, number: identity.season },
    update: {},
  });
  const episode = await tx.episode.upsert({
    where: { seasonId_number: { seasonId: season.id, number: identity.episode } },
    create: {
      seasonId: season.id,
      number: identity.episode,
      absoluteNumber: identity.absoluteNumber,
      title: identity.episodeTitle,
      overview: identity.overview,
      runtimeMinutes: probe.durationSeconds ? Math.max(1, Math.round(probe.durationSeconds / 60)) : null,
    },
    update: {},
  });
  return episode.id;
}

async function syncSubtitles(tx: Tx, versionId: string, file: FileData): Promise<void> {
  const wanted = [
    ...file.probe.subtitles.map((s) => ({
      streamIndex: s.index,
      externalPath: null as string | null,
      format: s.codec,
      language: s.language,
      title: s.title,
      isDefault: s.isDefault,
      isForced: s.isForced,
    })),
    ...(file.subtitles ?? []).map((s) => ({
      streamIndex: null as number | null,
      externalPath: s.externalPath,
      format: s.format,
      language: s.language,
      title: null,
      isDefault: false,
      isForced: false,
    })),
  ];
  const current = await tx.subtitleTrack.findMany({ where: { versionId } });
  const keep = new Set<string>();
  for (const track of wanted) {
    const match = current.find(
      (c) => !keep.has(c.id) && c.streamIndex === track.streamIndex && c.externalPath === track.externalPath,
    );
    // Preserva o id para não invalidar URLs já entregues.
    const saved = match
      ? await tx.subtitleTrack.update({ where: { id: match.id }, data: track })
      : await tx.subtitleTrack.create({ data: { ...track, versionId } });
    keep.add(saved.id);
  }
  await tx.subtitleTrack.deleteMany({ where: { versionId, id: { notIn: [...keep] } } });
}

export async function writeTechnicalData(tx: Tx, fileId: string, versionId: string, file: FileData): Promise<void> {
  const { probe } = file;
  await tx.mediaFile.update({
    where: { id: fileId },
    data: {
      bytes: BigInt(file.bytes),
      modifiedAt: file.modifiedAt,
      container: probe.container,
      videoCodec: probe.video.codec,
      bitrate: probe.bitrate === null ? null : BigInt(Math.round(probe.bitrate)),
      hdrFormat: probe.video.hdrFormat,
      probe: json(probe),
      ...(file.checksum ? { checksum: file.checksum } : {}),
      availability: 'AVAILABLE',
      missingAt: null,
      lastSeenAt: new Date(),
    },
  });
  await tx.mediaVersion.update({
    where: { id: versionId },
    data: { width: probe.video.width, height: probe.video.height, durationSeconds: probe.durationSeconds },
  });
  await tx.audioTrack.deleteMany({ where: { versionId, streamIndex: { notIn: probe.audio.map((a) => a.index) } } });
  for (const audio of probe.audio) {
    const data = {
      codec: audio.codec,
      language: audio.language,
      title: audio.title,
      channels: audio.channels,
      isDefault: audio.isDefault,
    };
    await tx.audioTrack.upsert({
      where: { versionId_streamIndex: { versionId, streamIndex: audio.index } },
      create: { versionId, streamIndex: audio.index, ...data },
      update: data,
    });
  }
  await syncSubtitles(tx, versionId, file);
  await tx.chapter.deleteMany({ where: { versionId } });
  await tx.chapter.createMany({
    data: probe.chapters.map((c, position) => ({
      versionId,
      position,
      title: c.title,
      startSeconds: c.startSeconds,
      endSeconds: c.endSeconds,
    })),
  });
}

export async function refreshPreferred(
  tx: Tx,
  owner: { mediaItemId: string } | { episodeId: string },
): Promise<void> {
  const versions = await tx.mediaVersion.findMany({
    where: owner,
    include: { files: { select: { availability: true, bitrate: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const preferred = preferredVersionId(versions);
  if (!preferred) return;
  await tx.mediaVersion.updateMany({ where: { ...owner, id: { not: preferred } }, data: { isPreferred: false } });
  await tx.mediaVersion.update({ where: { id: preferred }, data: { isPreferred: true } });
}

/** Uma obra está disponível se ao menos um arquivo (dela ou de seus episódios) estiver. */
export async function recalculateAvailability(db: Tx, mediaItemIds: string[]): Promise<void> {
  if (!mediaItemIds.length) return;
  await db.$executeRaw`
    UPDATE "MediaItem" m SET "availability" = CASE WHEN EXISTS (
      SELECT 1 FROM "MediaFile" f
      JOIN "MediaVersion" v ON v."id" = f."versionId"
      LEFT JOIN "Episode" e ON e."id" = v."episodeId"
      LEFT JOIN "Season" s ON s."id" = e."seasonId"
      WHERE COALESCE(v."mediaItemId", s."seriesId") = m."id" AND f."availability" = 'AVAILABLE'
    ) THEN 'AVAILABLE'::"Availability" ELSE 'UNAVAILABLE'::"Availability" END
    WHERE m."id" = ANY(${mediaItemIds}::uuid[])`;
}

export const versionOwner = {
  episode: { select: { season: { select: { seriesId: true } } } },
  mediaItem: { select: { libraryId: true, type: true } },
} satisfies Prisma.MediaVersionInclude;

/**
 * Cria ou atualiza os registros de um arquivo. Um arquivo já conhecido mantém a associação atual
 * (correções manuais são preservadas); apenas os dados técnicos são atualizados.
 * Chamar dentro de transação.
 */
export async function registerMedia(
  tx: Tx,
  libraryId: string,
  identity: CatalogIdentity,
  file: FileData,
): Promise<Registration> {
  await lockCatalog(tx, libraryId);
  const key = { storageLocationId: file.storageLocationId, relativePath: file.relativePath };
  const known = await tx.mediaFile.findUnique({
    where: { storageLocationId_relativePath: key },
    include: { version: { include: versionOwner } },
  });

  let mediaItemId: string;
  let mediaType: string;
  let episodeId: string | null;
  let versionId: string;
  let fileId: string;

  if (known) {
    const { version } = known;
    mediaItemId = version.mediaItemId ?? version.episode!.season.seriesId;
    const owner = await tx.mediaItem.findUniqueOrThrow({
      where: { id: mediaItemId },
      select: { libraryId: true },
    });
    if (owner.libraryId !== libraryId) throw new LibraryMismatchError();
    mediaType = version.mediaItem?.type ?? 'SERIES';
    episodeId = version.episodeId;
    versionId = version.id;
    fileId = known.id;
  } else {
    const item = await findOrCreateItem(tx, libraryId, identity, file.probe);
    mediaItemId = item.id;
    mediaType = item.type;
    episodeId =
      identity.kind === 'episode' ? await findOrCreateEpisode(tx, item.id, identity, file.probe) : null;
    const version = await tx.mediaVersion.create({
      data: {
        ...(episodeId ? { episodeId } : { mediaItemId }),
        label: file.versionLabel || qualityLabel(file.probe.video),
      },
    });
    versionId = version.id;
    const created = await tx.mediaFile.create({
      data: { ...key, versionId, bytes: BigInt(file.bytes), originalFilename: file.originalFilename },
    });
    fileId = created.id;
  }

  await writeTechnicalData(tx, fileId, versionId, file);
  await refreshPreferred(tx, episodeId ? { episodeId } : { mediaItemId });
  await recalculateAvailability(tx, [mediaItemId]);
  return { mediaItemId, mediaType, episodeId, versionId, fileId };
}
