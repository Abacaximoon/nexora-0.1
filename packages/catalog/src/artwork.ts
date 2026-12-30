import type { ArtworkType, Prisma, PrismaClient } from '@nexora/database';
import {
  extractRepresentativeThumbnail,
  type extractThumbnail,
  isWithin,
  MediaError,
  pickThumbnailTime,
  THUMBNAIL_PRESETS,
  type PathGuard,
  type ProbeResult,
  type ThumbnailPresetName,
} from '@nexora/media';
import type { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { lstat, readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { enqueueJob, type QueueData } from './jobs';

/** Pasta, dentro do cache, das imagens geradas a partir dos próprios vídeos. */
const THUMBNAILS = 'thumbnails';
/** Pastas das imagens baixadas de fornecedores, compartilhadas entre obras. */
export const TMDB_IMAGES = 'tmdb';
export const TVMAZE_IMAGES = 'tvmaze';
export const METADATA_IMAGES = ['anilist', 'kitsu', 'jikan', 'wikidata'];
export const DOWNLOADED_IMAGES: string[] = [TMDB_IMAGES, TVMAZE_IMAGES, ...METADATA_IMAGES];

export const isDownloadedImage = (localPath: string | null) =>
  DOWNLOADED_IMAGES.some((folder) => localPath?.startsWith(`${folder}/`));

const downloaded = (row: { localPath: string | null }) => isDownloadedImage(row.localPath);

export interface ArtworkSource {
  id: string;
  type: ArtworkType;
  remoteUrl: string | null;
  localPath: string | null;
}

/** URL que a interface usa: a arte externa, se houver; senão a rota autenticada da arte local. */
export function artworkUrl(artwork: ArtworkSource): string | null {
  return artwork.remoteUrl ?? (artwork.localPath ? `/api/artwork/${artwork.id}` : null);
}

/** Entre as artes de um dono, prefere a externa, a baixada e por último a tirada do vídeo. */
export function artworkUrlOfType(artwork: ArtworkSource[], type: ArtworkType): string | null {
  const ofType = artwork.filter((entry) => entry.type === type);
  const chosen =
    ofType.find((entry) => entry.remoteUrl) ?? ofType.find(downloaded) ?? ofType.find((entry) => entry.localPath);
  return chosen ? artworkUrl(chosen) : null;
}

const isForced = (payload: Prisma.JsonValue) =>
  Boolean(payload && typeof payload === 'object' && !Array.isArray(payload) && payload.force === true);

/**
 * Enfileira a geração de arte de um arquivo. Um pedido com `force` (conteúdo alterado) não pode se
 * perder na deduplicação: o job na fila passa a ser forçado; o que já está rodando libera a chave e
 * ganha um sucessor.
 */
export async function enqueueArtworkJob(
  prisma: PrismaClient,
  queue: Queue<QueueData>,
  fileId: string,
  force = false,
) {
  const payload = { fileId, force };
  const request = { type: 'THUMBNAIL' as const, targetId: fileId, payload };
  let result = await enqueueJob(prisma, queue, request);
  // Limitado: cada volta só acontece se o job ativo mudar de estado entre a leitura e a escrita.
  for (let attempt = 0; force && !result.created && !isForced(result.job.payload) && attempt < 3; attempt += 1) {
    const { id, status, dedupeKey } = result.job;
    if (status === 'QUEUED') {
      // Condicional: se o worker acabou de assumir o job, ele pode já ter lido o payload antigo.
      const { count } = await prisma.processingJob.updateMany({
        where: { id, status: 'QUEUED' },
        data: { payload },
      });
      if (count) return { job: { ...result.job, payload }, created: false };
    } else {
      await prisma.processingJob.updateMany({
        where: { id, status: 'RUNNING', dedupeKey },
        data: { dedupeKey: null },
      });
    }
    result = await enqueueJob(prisma, queue, request);
  }
  return result;
}

/**
 * A última geração deste arquivo falhou na extração há pouco? Evita repetir a falha a cada scan.
 * Só conta o job mais recente e com `result.failed`: Redis ou FFmpeg fora do ar não são culpa do
 * arquivo.
 */
export async function recentArtworkFailure(
  prisma: PrismaClient,
  fileId: string,
  sinceMs = 24 * 3_600_000,
): Promise<boolean> {
  const job = await prisma.processingJob.findFirst({
    where: { type: 'THUMBNAIL', targetId: fileId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { status: true, result: true, createdAt: true, finishedAt: true },
  });
  if (job?.status !== 'FAILED') return false;
  if ((job.finishedAt ?? job.createdAt).getTime() < Date.now() - sinceMs) return false;
  const { result } = job;
  if (!result || typeof result !== 'object' || Array.isArray(result)) return false;
  return Array.isArray(result.failed) && result.failed.length > 0;
}

/** Capa e fundo de uma obra. */
const ITEM_TYPES = ['BACKDROP', 'POSTER'] as const;

/** Algum dos tipos está sem arte externa e sem arte local com o arquivo presente no cache? */
async function lacks(
  prisma: PrismaClient,
  cacheDir: string,
  owner: { episodeId: string } | { mediaItemId: string },
  types: readonly ArtworkType[],
): Promise<boolean> {
  const rows = await prisma.artwork.findMany({
    where: { ...owner, type: { in: [...types] } },
    select: { type: true, localPath: true, remoteUrl: true },
  });
  for (const type of types) {
    if (!(await usable(cacheDir, rows.filter((row) => row.type === type)))) return true;
  }
  return false;
}

/**
 * Falta arte para o arquivo? Vale para o dono direto e, em episódios, também para a capa e o fundo
 * da série. Usado pelo scan para completar o acervo antigo, refazer o que falhou e recriar imagens
 * apagadas do cache.
 *
 * `seriesMemo` guarda a resposta da série durante um scan, para não consultá-la a cada episódio.
 */
export async function versionNeedsArtwork(
  prisma: PrismaClient,
  version: {
    episodeId: string | null;
    mediaItemId: string | null;
    episode?: { season: { seriesId: string } } | null;
  },
  cacheDir: string,
  seriesMemo?: Map<string, boolean>,
): Promise<boolean> {
  if (version.episodeId) {
    if (await lacks(prisma, cacheDir, { episodeId: version.episodeId }, ['THUMBNAIL'])) return true;
    const seriesId = version.episode?.season.seriesId;
    if (!seriesId) return false;
    const missing = seriesMemo?.get(seriesId) ?? (await lacks(prisma, cacheDir, { mediaItemId: seriesId }, ITEM_TYPES));
    seriesMemo?.set(seriesId, missing);
    return missing;
  }
  return version.mediaItemId ? lacks(prisma, cacheDir, { mediaItemId: version.mediaItemId }, ITEM_TYPES) : false;
}

export interface ArtworkContext {
  prisma: PrismaClient;
  guard: PathGuard;
  cacheDir: string;
  ffmpegPath: string;
  /** Substituído nos testes. */
  extract?: typeof extractThumbnail;
}

export type ArtworkResult = {
  generated: string[];
  failed: string[];
  skipped?: 'missing' | 'unavailable' | 'path';
};

interface Target {
  label: string;
  owner: { episodeId: string } | { mediaItemId: string };
  ownerId: string;
  type: ArtworkType;
  preset: ThumbnailPresetName;
  seed: string;
  force: boolean;
}

const itemTargets = (label: string, mediaItemId: string, force: boolean): Target[] =>
  ITEM_TYPES.map((type) => ({
    label: `${label}:${type}`,
    owner: { mediaItemId },
    ownerId: mediaItemId,
    type,
    preset: type === 'BACKDROP' ? 'backdrop' : 'poster',
    // O mesmo seed: capa e fundo saem do mesmo quadro.
    seed: `${mediaItemId}:artwork`,
    force,
  }));

/** Caminho do arquivo de cache, ou null se o valor do banco apontar para fora dele. */
function cachePath(cacheDir: string, localPath: string): string | null {
  const root = path.resolve(cacheDir);
  const target = path.resolve(root, localPath);
  return target !== root && isWithin(root, target) ? target : null;
}

async function cached(cacheDir: string, localPath: string): Promise<boolean> {
  const target = cachePath(cacheDir, localPath);
  return target !== null && stat(target).then((info) => info.isFile(), () => false);
}

/** Há uma arte que a interface consiga exibir entre estas linhas? */
async function usable(cacheDir: string, rows: { localPath: string | null; remoteUrl: string | null }[]) {
  for (const row of rows) {
    if (row.remoteUrl || (row.localPath && (await cached(cacheDir, row.localPath)))) return true;
  }
  return false;
}

async function discard(cacheDir: string, localPath: string): Promise<void> {
  const target = cachePath(cacheDir, localPath);
  if (target) await unlink(target).catch(() => undefined);
}

/** Linhas que a nova imagem substituiria; null quando a arte atual deve ficar. */
async function replaceable(
  db: Pick<Prisma.TransactionClient, 'artwork'>,
  cacheDir: string,
  target: Target,
) {
  const rows = await db.artwork.findMany({
    where: { ...target.owner, type: target.type },
    select: { id: true, localPath: true, remoteUrl: true },
  });
  // Arte externa ou baixada nunca é trocada nem apagada por um quadro do vídeo.
  if (rows.some((row) => row.remoteUrl)) return null;
  const fetched = rows.filter(downloaded);
  if (fetched.length && (await usable(cacheDir, fetched))) return null;
  // Imagem baixada sumida do cache: o quadro do vídeo cobre a falta até ela voltar.
  const own = rows.filter((row) => !downloaded(row));
  if (!target.force && (await usable(cacheDir, own))) return null;
  return own;
}

async function generate(
  ctx: ArtworkContext,
  source: string,
  duration: number | null,
  target: Target,
  analysisCache: Map<string, number[]>,
) {
  const { prisma, cacheDir } = ctx;
  if (!(await replaceable(prisma, cacheDir, target))) return false;

  const preset = THUMBNAIL_PRESETS[target.preset];
  const newPath = () => `${THUMBNAILS}/${randomUUID()}.jpg`;
  const extractWith = async (extract: typeof extractThumbnail) => {
    const extractAt = async (timestampSeconds: number) => {
      const localPath = newPath();
      await extract(source, path.resolve(cacheDir, localPath), {
        ffmpegPath: ctx.ffmpegPath,
        timestampSeconds,
        preset,
      });
      return localPath;
    };
    const time = pickThumbnailTime(duration, target.seed);
    return extractAt(time).catch((error: unknown) => {
      // Duração errada ou índice ruim podem impedir o salto: o começo do vídeo ainda costuma abrir.
      if (time > 0 && error instanceof MediaError && error.code === 'THUMBNAIL_FAILED') return extractAt(0);
      throw error;
    });
  };
  const extractBest = async () => {
    const localPath = newPath();
    await extractRepresentativeThumbnail(source, path.resolve(cacheDir, localPath), {
      ffmpegPath: ctx.ffmpegPath,
      preset,
      seed: target.seed,
      durationSeconds: duration,
      analysisCache,
    });
    return localPath;
  };
  const localPath = await (ctx.extract ? extractWith(ctx.extract) : extractBest());

  let old: { id: string; localPath: string | null }[] | null;
  try {
    old = await prisma.$transaction(async (tx) => {
      // Episódios da mesma série são processados em paralelo e disputam a capa da série.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`nexora.artwork:${target.ownerId}`}))`;
      const rows = await replaceable(tx, cacheDir, target);
      if (!rows) return null;
      await tx.artwork.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
      await tx.artwork.create({
        data: {
          ...target.owner,
          type: target.type,
          localPath,
          isPrimary: true,
          width: preset.width,
          height: preset.height,
        },
      });
      return rows;
    });
  } catch (error) {
    await discard(cacheDir, localPath);
    throw error;
  }
  if (!old) {
    await discard(cacheDir, localPath);
    return false;
  }
  for (const row of old) if (row.localPath) await discard(cacheDir, row.localPath);
  return true;
}

/**
 * Gera as imagens do dono do arquivo a partir de um quadro do próprio vídeo: miniatura do episódio
 * (e, se a série ainda não tiver, capa e fundo dela) ou capa e fundo da obra. `force` refaz a arte
 * do dono direto, nunca a da série. Falta de FFmpeg é lançada para o job tentar de novo.
 */
export async function generateArtworkForFile(
  ctx: ArtworkContext,
  fileId: string,
  { force = false }: { force?: boolean } = {},
): Promise<ArtworkResult> {
  const result: ArtworkResult = { generated: [], failed: [] };
  const file = await ctx.prisma.mediaFile.findUnique({
    where: { id: fileId },
    include: {
      storageLocation: true,
      version: {
        include: {
          mediaItem: { select: { id: true, type: true } },
          episode: { select: { id: true, season: { select: { seriesId: true } } } },
        },
      },
    },
  });
  if (!file) return { ...result, skipped: 'missing' };
  if (file.availability !== 'AVAILABLE') return { ...result, skipped: 'unavailable' };

  let source: string;
  try {
    source = await ctx.guard.resolveInside(file.storageLocation.path, file.relativePath);
  } catch {
    return { ...result, skipped: 'path' };
  }

  const { version } = file;
  const duration =
    version.durationSeconds ?? (file.probe as unknown as ProbeResult | null)?.durationSeconds ?? null;
  const targets: Target[] = [];
  if (version.episodeId) {
    targets.push({
      label: 'episode:THUMBNAIL',
      owner: { episodeId: version.episodeId },
      ownerId: version.episodeId,
      type: 'THUMBNAIL',
      preset: 'still',
      seed: `${version.episodeId}:still`,
      force,
    });
    const seriesId = version.episode?.season.seriesId;
    if (seriesId) targets.push(...itemTargets('series', seriesId, false));
  } else if (version.mediaItemId) {
    targets.push(...itemTargets('media', version.mediaItemId, force));
  }

  const analysisCache = new Map<string, number[]>();
  for (const target of targets) {
    try {
      if (await generate(ctx, source, duration, target, analysisCache)) result.generated.push(target.label);
    } catch (error) {
      // Só a extração falha "por arquivo"; banco e FFmpeg ausente devem repetir o job.
      if (!(error instanceof MediaError) || error.code === 'FFMPEG_UNAVAILABLE') throw error;
      result.failed.push(target.label);
    }
  }
  return result;
}

/** Só os nomes criados aqui (inclusive temporários): arquivos de terceiros nunca são apagados. */
const OWN_IMAGE = /^([0-9a-f-]{36}|[0-9a-f]{32})(\.tmp-[0-9a-f-]{36})?\.(jpg|png)$/;

/**
 * Apaga imagens geradas que nenhuma arte referencia (obra excluída, job interrompido...). As
 * recentes ficam: a extração grava o arquivo antes de confirmar a linha no banco.
 */
export async function removeOrphanArtwork(
  { prisma, cacheDir }: Pick<ArtworkContext, 'prisma' | 'cacheDir'>,
  { minAgeMs = 3_600_000, now = Date.now() }: { minAgeMs?: number; now?: number } = {},
): Promise<number> {
  const candidates: string[] = [];
  const folders = [THUMBNAILS, ...DOWNLOADED_IMAGES];
  for (const folder of folders) {
    const directory = path.join(cacheDir, folder);
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isFile() || !OWN_IMAGE.test(entry.name)) continue;
      const info = await lstat(path.join(directory, entry.name)).catch(() => null);
      if (info && now - info.mtimeMs >= minAgeMs) candidates.push(`${folder}/${entry.name}`);
    }
  }
  if (!candidates.length) return 0;

  const rows = await prisma.artwork.findMany({
    where: { OR: folders.map((folder) => ({ localPath: { startsWith: `${folder}/` } })) },
    select: { localPath: true },
  });
  const referenced = new Set(rows.map((row) => row.localPath));
  let removed = 0;
  for (const name of candidates) {
    if (referenced.has(name)) continue;
    await unlink(path.join(cacheDir, name)).then(
      () => (removed += 1),
      () => undefined,
    );
  }
  return removed;
}
