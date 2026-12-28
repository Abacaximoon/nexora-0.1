import type { Prisma, PrismaClient } from '@nexora/database';
import { inspectDirectory, type PathGuard } from '@nexora/media';
import { stat } from 'node:fs/promises';
import { recalculateAvailability, refreshPreferred, versionOwner } from './register';

export interface ReconcileResult {
  unavailable: number;
  restored: number;
}

const FILESYSTEM_SAMPLE = 50;

export interface LocationRef {
  id: string;
  path: string;
  filesystemId: string | null;
}

/**
 * Detecta um ponto de montagem vazio (NAS/disco desmontado). Se o sistema de arquivos mudou e
 * nenhum arquivo conhecido está lá, o local fica UNAVAILABLE e nada deve ser lido como ausente.
 * Se algum arquivo conhecido está presente (o número do dispositivo mudou), adota o novo id.
 */
export async function verifyFilesystem(
  prisma: PrismaClient,
  guard: PathGuard,
  location: LocationRef,
): Promise<boolean> {
  let current: string | null = null;
  try {
    current = (await inspectDirectory(await guard.resolve(location.path))).filesystemId;
  } catch {
    return false;
  }
  if (!location.filesystemId || !current || current === location.filesystemId) return true;

  const known = await prisma.mediaFile.findMany({
    where: { storageLocationId: location.id },
    select: { relativePath: true },
    orderBy: { lastSeenAt: 'desc' },
    take: FILESYSTEM_SAMPLE,
  });
  let trusted = known.length === 0;
  for (const file of known) {
    try {
      trusted = (await stat(await guard.resolveInside(location.path, file.relativePath))).isFile();
    } catch {
      trusted = false;
    }
    if (trusted) break;
  }
  await prisma.storageLocation.update({
    where: { id: location.id },
    data: trusted ? { filesystemId: current } : { status: 'UNAVAILABLE', lastCheckedAt: new Date() },
  });
  return trusted;
}

/**
 * Compara o banco com o disco. Nunca apaga registros: só alterna a disponibilidade.
 * Erros que não sejam "não encontrado" (ex.: permissão) não marcam o arquivo como ausente.
 */
export async function reconcileFiles(
  prisma: PrismaClient,
  guard: PathGuard,
  where: Prisma.MediaFileWhereInput,
  locationReadable = true,
): Promise<ReconcileResult> {
  const result: ReconcileResult = { unavailable: 0, restored: 0 };
  const items = new Set<string>();
  const movies = new Set<string>();
  const episodes = new Set<string>();
  let cursor: string | undefined;

  for (;;) {
    const files = await prisma.mediaFile.findMany({
      where,
      include: { storageLocation: { select: { path: true } }, version: { include: versionOwner } },
      orderBy: { id: 'asc' },
      take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!files.length) break;
    cursor = files.at(-1)!.id;

    const missing: string[] = [];
    const found: string[] = [];
    for (const file of files) {
      let present = false;
      if (locationReadable) {
        try {
          const absolute = await guard.resolveInside(file.storageLocation.path, file.relativePath);
          present = (await stat(absolute)).isFile();
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code !== 'ENOENT' && code !== 'ENOTDIR') continue;
        }
      }
      if (present === (file.availability === 'AVAILABLE')) continue;
      (present ? found : missing).push(file.id);
      const { version } = file;
      items.add(version.mediaItemId ?? version.episode!.season.seriesId);
      if (version.episodeId) episodes.add(version.episodeId);
      else movies.add(version.mediaItemId!);
    }

    if (missing.length) {
      await prisma.mediaFile.updateMany({
        where: { id: { in: missing } },
        data: { availability: 'UNAVAILABLE', missingAt: new Date() },
      });
    }
    if (found.length) {
      await prisma.mediaFile.updateMany({
        where: { id: { in: found } },
        data: { availability: 'AVAILABLE', missingAt: null, lastSeenAt: new Date() },
      });
    }
    result.unavailable += missing.length;
    result.restored += found.length;
  }

  for (const mediaItemId of movies) await refreshPreferred(prisma, { mediaItemId });
  for (const episodeId of episodes) await refreshPreferred(prisma, { episodeId });
  await recalculateAvailability(prisma, [...items]);
  return result;
}
