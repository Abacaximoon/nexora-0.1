import type { Prisma, PrismaClient } from '@nexora/database';
import {
  buildEpisodeRelativePath,
  buildMovieRelativePath,
  extensionOf,
  inspectDirectory,
  placeFile,
  qualityLabel,
  sanitizeFileSegment,
  sanitizeVideoFileName,
  SUBTITLE_EXTENSIONS,
  type PathGuard,
  type ProbeResult,
} from '@nexora/media';
import { readdir, realpath, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { verifyFilesystem } from './availability';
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
  try {
    const video = await placeFile(request.source, desired);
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

    const result = await prisma.$transaction(
      async (tx) => {
        const registration = await registerMedia(tx, request.libraryId, request.identity, {
          storageLocationId: destination.storageLocationId,
          relativePath: toPosix(path.relative(destination.locationPath, video.path)),
          bytes: info.size,
          modifiedAt: (await stat(video.path)).mtime,
          probe: request.probe,
          checksum: request.checksum,
          originalFilename: request.originalFilename,
          versionLabel: request.versionLabel,
          subtitles,
        });
        await request.finalize?.(tx, registration);
        return registration;
      },
      { maxWait: 15_000, timeout: 60_000 },
    );

    for (const entry of placed) await removeOriginal(entry.source, entry.path);
    return result;
  } catch (error) {
    for (const entry of placed) if (entry.created) await unlink(entry.path).catch(() => undefined);
    throw error;
  }
}
