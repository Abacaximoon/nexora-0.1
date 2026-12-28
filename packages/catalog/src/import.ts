import type { Prisma, PrismaClient } from '@nexora/database';
import {
  buildEpisodeRelativePath,
  buildMovieRelativePath,
  computeSha256,
  extensionOf,
  inspectDirectory,
  MediaError,
  placeFile,
  qualityLabel,
  sanitizeFileSegment,
  sanitizeVideoFileName,
  SUBTITLE_EXTENSIONS,
  withSuffix,
  type PathGuard,
  type ProbeResult,
} from '@nexora/media';
import { readdir, realpath, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { verifyFilesystem } from './availability';
import { DuplicateError, withDuplicates, type Duplicate } from './duplicates';
import { registerMedia, type CatalogIdentity, type ExternalSubtitle, type Registration } from './register';

export class ImportError extends Error {
  constructor(
    readonly code: 'NO_LIBRARY_FOLDER' | 'INSUFFICIENT_STORAGE',
    message: string,
  ) {
    super(message);
  }
}

export const toPosix = (value: string) => value.split(path.sep).join('/');

export interface Sidecar {
  absolutePath: string;
  /** Parte após o nome do vídeo, ex.: ".pt-BR.srt". */
  suffix: string;
  format: string;
  language: string | null;
}

/** Legendas com o mesmo nome-base do vídeo (opcionalmente com idioma). */
export async function findSidecars(videoPath: string): Promise<Sidecar[]> {
  const { dir, name } = path.parse(videoPath);
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.flatMap((entry) => {
    if (!entry.isFile() || !entry.name.startsWith(`${name}.`)) return [];
    const suffix = entry.name.slice(name.length);
    const match = /^(?:\.([a-z]{2,3}(?:-[A-Za-z]{2,4})?))?(?:\.(forced|sdh|default))?\.([a-z]+)$/i.exec(suffix);
    const format = match?.[3]?.toLowerCase();
    if (!format || !(SUBTITLE_EXTENSIONS as readonly string[]).includes(format)) return [];
    return [{ absolutePath: path.join(dir, entry.name), suffix, format, language: match![1] ?? null }];
  });
}

const AUDIO_SIDECAR_EXTENSIONS = ['mka', 'm4a', 'aac', 'ac3', 'eac3', 'dts', 'flac', 'mp3', 'opus'];

/**
 * Faixas de áudio externas com o mesmo nome-base do vídeo. São apenas reconhecidas: o catálogo e o
 * player ainda não as reproduzem, e o arquivo não é alterado.
 */
export async function findAudioSidecars(videoPath: string): Promise<string[]> {
  const { dir, name } = path.parse(videoPath);
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.startsWith(`${name}.`) &&
        AUDIO_SIDECAR_EXTENSIONS.includes(extensionOf(entry.name)),
    )
    .map((entry) => path.join(dir, entry.name));
}

/** Primeira pasta gravável da biblioteca com espaço suficiente. */
export async function chooseDestination(
  prisma: PrismaClient,
  guard: PathGuard,
  libraryId: string,
  bytes: number,
) {
  const folders = await prisma.libraryFolder.findMany({
    where: { libraryId },
    include: { storageLocation: true },
    orderBy: { createdAt: 'asc' },
  });
  let lackingSpace = false;
  for (const folder of folders) {
    try {
      const locationPath = await guard.resolve(folder.storageLocation.path);
      const directory = await guard.resolveInside(locationPath, folder.relativePath);
      const info = await inspectDirectory(directory);
      if (!info.writable || !(await verifyFilesystem(prisma, guard, folder.storageLocation))) continue;
      if (info.freeBytes !== null && info.freeBytes < bytes) {
        lackingSpace = true;
        continue;
      }
      return { storageLocationId: folder.storageLocationId, locationPath, folder: folder.relativePath };
    } catch {
      // Pasta inacessível: tenta a próxima.
    }
  }
  throw lackingSpace
    ? new ImportError('INSUFFICIENT_STORAGE', 'Não há espaço suficiente nas pastas da biblioteca.')
    : new ImportError('NO_LIBRARY_FOLDER', 'A biblioteca não tem uma pasta disponível e gravável.');
}

function targetName(
  identity: CatalogIdentity,
  probe: ProbeResult,
  originalFilename: string,
  organize: boolean,
  keepOriginalName: boolean,
): string {
  const extension = extensionOf(originalFilename);
  if (organize && keepOriginalName) {
    const organized = targetName(identity, probe, originalFilename, true, false);
    return `${path.posix.dirname(organized)}/${sanitizeVideoFileName(originalFilename)}`;
  }
  if (organize) {
    return identity.kind === 'episode'
      ? buildEpisodeRelativePath({
          series: identity.title,
          season: identity.season,
          episode: identity.episode,
          episodeTitle: identity.episodeTitle,
          extension,
        })
      : buildMovieRelativePath({
          title: identity.title,
          year: identity.year,
          quality: qualityLabel(probe.video),
          extension,
        });
  }
  const directory =
    identity.kind === 'episode'
      ? `${sanitizeFileSegment(identity.title, 'Série', 100)}/Temporada ${String(identity.season).padStart(2, '0')}`
      : sanitizeFileSegment(`${identity.title}${identity.year ? ` (${identity.year})` : ''}`, 'Filme', 140);
  return `${directory}/${sanitizeVideoFileName(originalFilename)}`;
}

/** Proteção para não apagar a origem quando ela e o destino são a mesma entrada do diretório. */
async function removeOriginal(source: string, destination: string): Promise<void> {
  const [a, b] = await Promise.all([source, destination].map((p) => realpath(p).catch(() => p)));
  if (a!.toLowerCase() === b!.toLowerCase()) return;
  await unlink(source).catch((error: unknown) => {
    console.warn(JSON.stringify({ level: 'warn', msg: 'Origem não removida após importar', error: (error as Error).message }));
  });
}

export interface ImportRequest {
  source: string;
  libraryId: string;
  identity: CatalogIdentity;
  probe: ProbeResult;
  originalFilename: string;
  organize: boolean;
  /** Com organize, usa as pastas padrão mas mantém o nome do arquivo. */
  keepOriginalName?: boolean;
  checksum?: string | null;
  versionLabel?: string | null;
  /** Executado na mesma transação do registro. */
  finalize?: (tx: Prisma.TransactionClient, result: Registration) => Promise<void>;
  /**
   * Recusa conteúdo já presente na biblioteca: executa na transação travada e, depois de
   * confirmada, lança DuplicateError. Sem ele (decisão manual) a cópia vira uma versão.
   */
  dedupe?: (tx: Prisma.TransactionClient, duplicate: Duplicate) => Promise<void>;
}

const NO_SPACE = new Set(['ENOSPC', 'EDQUOT']);
const UNUSABLE_FOLDER = new Set(['EROFS', 'EACCES', 'EPERM', 'ENOENT', 'ENOTDIR', 'EIO']);

/** Falhas de disco no destino viram conflitos recuperáveis, sem expor caminhos. */
function destinationError(error: unknown): unknown {
  const code = (error as NodeJS.ErrnoException).code ?? '';
  if (NO_SPACE.has(code)) {
    return new ImportError('INSUFFICIENT_STORAGE', 'Não há espaço suficiente nas pastas da biblioteca.');
  }
  if (UNUSABLE_FOLDER.has(code) || error instanceof MediaError) {
    return new ImportError('NO_LIBRARY_FOLDER', 'A pasta da biblioteca ficou indisponível durante a importação.');
  }
  return error;
}

/**
 * Como placeFile, mas sem reutilizar o caminho de um registro cujo arquivo sumiu e que pertence a
 * outro conteúdo ou a uma obra movida para outra biblioteca.
 */
async function placeUnreserved(
  prisma: PrismaClient,
  request: ImportRequest,
  destination: { storageLocationId: string; locationPath: string },
  desired: string,
) {
  for (let attempt = 1; ; attempt += 1) {
    const placed = await placeFile(request.source, withSuffix(desired, attempt));
    if (!request.dedupe) return placed;
    const known = await prisma.mediaFile.findUnique({
      where: {
        storageLocationId_relativePath: {
          storageLocationId: destination.storageLocationId,
          relativePath: toPosix(path.relative(destination.locationPath, placed.path)),
        },
      },
      include: {
        version: {
          include: {
            mediaItem: { select: { libraryId: true } },
            episode: { include: { season: { include: { series: { include: { mediaItem: true } } } } } },
          },
        },
      },
    });
    const owner = known && (known.version.mediaItem ?? known.version.episode?.season.series.mediaItem);
    if (!known || (known.checksum === request.checksum && owner?.libraryId === request.libraryId)) return placed;
    if (placed.created) await unlink(placed.path);
    if (attempt >= 100) {
      throw new ImportError('NO_LIBRARY_FOLDER', 'Não há um nome livre para o arquivo na biblioteca.');
    }
  }
}

/**
 * Coloca o arquivo (e legendas) na biblioteca sem sobrescrever, grava o catálogo e só então
 * remove a origem. Em erro, o destino é desfeito e a origem permanece intacta.
 */
export async function importIntoLibrary(
  prisma: PrismaClient,
  guard: PathGuard,
  request: ImportRequest,
): Promise<Registration> {
  const info = await stat(request.source);
  const { dedupe } = request;
  let hash = request.checksum ?? null;
  const query = {
    libraryId: request.libraryId,
    bytes: info.size,
    checksum: async () => (hash ??= await computeSha256(request.source)),
  };
  // Antes de exigir espaço ou copiar: uma duplicata não precisa de destino.
  if (dedupe) {
    const existing = await withDuplicates(prisma, guard, query, async (tx, [first]) => {
      if (first) await dedupe(tx, first);
      return first;
    });
    if (existing) throw new DuplicateError(existing.mediaItemId);
    request = { ...request, checksum: await query.checksum() };
  }
  const destination = await chooseDestination(prisma, guard, request.libraryId, info.size);
  const relative = targetName(
    request.identity,
    request.probe,
    request.originalFilename,
    request.organize,
    request.keepOriginalName ?? false,
  );
  const desired = await guard.resolveInside(
    destination.locationPath,
    path.join(destination.folder, relative),
  );
  const sidecars = await findSidecars(request.source);

  const placed: { source: string; path: string; created: boolean }[] = [];
  const discard = async () => {
    for (const entry of placed.splice(0)) if (entry.created) await unlink(entry.path).catch(() => undefined);
  };
  let registering = false;
  try {
    const video = await placeUnreserved(prisma, request, destination, desired);
    placed.push({ source: request.source, ...video });
    const stem = path.join(path.dirname(video.path), path.parse(video.path).name);
    const subtitles: ExternalSubtitle[] = [];
    for (const sidecar of sidecars) {
      const moved = await placeFile(sidecar.absolutePath, `${stem}${sidecar.suffix}`);
      placed.push({ source: sidecar.absolutePath, ...moved });
      subtitles.push({
        externalPath: toPosix(path.relative(destination.locationPath, moved.path)),
        format: sidecar.format,
        language: sidecar.language,
      });
    }

    const key = {
      storageLocationId: destination.storageLocationId,
      relativePath: toPosix(path.relative(destination.locationPath, video.path)),
    };
    const modifiedAt = (await stat(video.path)).mtime;
    const register = async (tx: Prisma.TransactionClient) => {
      const registration = await registerMedia(tx, request.libraryId, request.identity, {
        ...key,
        bytes: info.size,
        modifiedAt,
        probe: request.probe,
        checksum: request.checksum,
        originalFilename: request.originalFilename,
        versionLabel: request.versionLabel,
        subtitles,
      });
      // Um scan simultâneo pode ter posto o destino na caixa de entrada.
      await tx.inboxFile.updateMany({
        where: { ...key, uploadSessionId: null },
        data: { status: 'IMPORTED', mediaItemId: registration.mediaItemId, error: null },
      });
      await request.finalize?.(tx, registration);
      return registration;
    };

    registering = true;
    const outcome = dedupe
      ? await withDuplicates(prisma, guard, { ...query, own: key }, async (tx, [duplicate]) => {
          if (!duplicate) return { registration: await register(tx) };
          // Ainda com o catálogo travado: o scan não chega a indexar a cópia descartada.
          await discard();
          await tx.inboxFile.deleteMany({ where: { ...key, uploadSessionId: null } });
          await dedupe(tx, duplicate);
          return { duplicate };
        })
      : { registration: await prisma.$transaction(register, { maxWait: 15_000, timeout: 60_000 }) };
    if (!outcome.registration) throw new DuplicateError(outcome.duplicate.mediaItemId);

    for (const entry of placed) await removeOriginal(entry.source, entry.path);
    return outcome.registration;
  } catch (error) {
    await discard();
    throw registering ? error : destinationError(error);
  }
}
