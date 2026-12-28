import {
  buildSuggestion,
  findSidecars,
  json,
  lockCatalog,
  reconcileFiles,
  verifyFilesystem,
  refreshPreferred,
  recalculateAvailability,
  registerMedia,
  toPosix,
  versionOwner,
  writeTechnicalData,
  type ExternalSubtitle,
} from '@nexora/catalog';
import type { Library, Prisma } from '@nexora/database';
import {
  identify,
  inspectDirectory,
  MediaError,
  probeMedia,
  walkVideoFiles,
  type ProbeResult,
} from '@nexora/media';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { log, PermanentError, type Context, type Report } from './context';

const STILL_COPYING_MS = 5000;

interface Counters {
  found: number;
  indexed: number;
  updated: number;
  inbox: number;
  failed: number;
  skipped: number;
  unavailable: number;
  restored: number;
}

interface Folder {
  storageLocationId: string;
  locationPath: string;
  directory: string;
}

async function externalSubtitles(folder: Folder, video: string): Promise<ExternalSubtitle[]> {
  return (await findSidecars(video)).map((s) => ({
    externalPath: toPosix(path.relative(folder.locationPath, s.absolutePath)),
    format: s.format,
    language: s.language,
  }));
}

async function indexFile(
  context: Context,
  library: Library,
  folder: Folder,
  absolute: string,
  counters: Counters,
): Promise<void> {
  const { prisma, guard, env } = context;
  await guard.resolveInside(folder.locationPath, absolute);
  const info = await stat(absolute);
  if (Date.now() - info.mtimeMs < STILL_COPYING_MS) {
    counters.skipped += 1;
    return;
  }
  const relativePath = toPosix(path.relative(folder.locationPath, absolute));
  const key = { storageLocationId: folder.storageLocationId, relativePath };
  const probeNow = (): Promise<ProbeResult> => probeMedia(absolute, { ffprobePath: env.ffprobePath });
  const subtitles = await externalSubtitles(folder, absolute);
  const fileData = (probe: ProbeResult) => ({
    ...key,
    bytes: info.size,
    modifiedAt: info.mtime,
    probe,
    originalFilename: path.basename(absolute),
    subtitles,
  });

  const known = await prisma.mediaFile.findUnique({
    where: { storageLocationId_relativePath: key },
    include: { version: { include: { ...versionOwner, subtitleTracks: true } } },
  });

  if (known) {
    const { version } = known;
    const sameContent =
      known.bytes === BigInt(info.size) && known.modifiedAt?.getTime() === info.mtime.getTime() && known.probe;
    const stored = version.subtitleTracks.flatMap((t) => (t.externalPath ? [t.externalPath] : [])).sort();
    const sameSubtitles = stored.join('\n') === subtitles.map((s) => s.externalPath).sort().join('\n');
    if (sameContent && sameSubtitles && known.availability === 'AVAILABLE') {
      await prisma.mediaFile.update({ where: { id: known.id }, data: { lastSeenAt: new Date() } });
      counters.skipped += 1;
      return;
    }
    const probe = sameContent ? (known.probe as unknown as ProbeResult) : await probeNow();
    const mediaItemId = version.mediaItemId ?? version.episode!.season.seriesId;
    await prisma.$transaction(async (tx) => {
      await lockCatalog(tx, library.id);
      await writeTechnicalData(tx, known.id, version.id, fileData(probe));
      await refreshPreferred(tx, version.episodeId ? { episodeId: version.episodeId } : { mediaItemId });
      await recalculateAvailability(tx, [mediaItemId]);
    });
    counters.updated += 1;
    return;
  }

  const previous = await prisma.inboxFile.findUnique({ where: { storageLocationId_relativePath: key } });
  if (previous) {
    const sameSize = previous.bytes === BigInt(info.size);
    // Um ignorado só volta se o arquivo mudou depois de ter sido ignorado.
    const keep =
      previous.status === 'IGNORED'
        ? sameSize && info.mtime <= previous.updatedAt
        : previous.status === 'NEEDS_REVIEW' && sameSize;
    if (keep) {
      counters.skipped += 1;
      return;
    }
  }

  const identification = identify(toPosix(path.relative(folder.directory, absolute)), library.type);
  let probe: ProbeResult | null = null;
  let problem: string | null = null;
  try {
    probe = await probeNow();
  } catch (error) {
    if (!(error instanceof MediaError) || error.code === 'FFMPEG_UNAVAILABLE') throw error;
    problem = error.message;
    counters.failed += 1;
  }

  if (probe && identification.identity) {
    const identity = identification.identity;
    await prisma.$transaction(async (tx) => {
      const result = await registerMedia(tx, library.id, identity, fileData(probe));
      await tx.inboxFile.updateMany({
        where: key,
        data: { status: 'IMPORTED', mediaItemId: result.mediaItemId, error: null },
      });
    });
    counters.indexed += 1;
    return;
  }

  const data = {
    libraryId: library.id,
    bytes: BigInt(info.size),
    originalFilename: path.basename(absolute),
    status: 'NEEDS_REVIEW' as const,
    error: problem,
    ...(probe ? { probe: json(probe) } : {}),
    suggestion: buildSuggestion({
      identification,
      probe,
      filename: path.basename(absolute),
      relativePath,
      libraryType: library.type,
    }),
  };
  if (previous) {
    // Se o usuário mexeu no item durante a análise, a decisão dele vale.
    const { count } = await prisma.inboxFile.updateMany({
      where: { id: previous.id, status: previous.status, updatedAt: previous.updatedAt },
      data: { ...data, trashedAt: null },
    });
    if (!count) {
      counters.skipped += 1;
      return;
    }
  } else {
    await prisma.inboxFile.upsert({
      where: { storageLocationId_relativePath: key },
      create: { ...key, ...data },
      update: {},
    });
  }
  counters.inbox += 1;
}

export async function scanLibrary(
  context: Context,
  libraryId: string,
  report: Report,
): Promise<Prisma.InputJsonValue> {
  const { prisma, guard } = context;
  const library = await prisma.library.findUnique({
    where: { id: libraryId },
    include: { folders: { include: { storageLocation: true } } },
  });
  if (!library) throw new PermanentError('Biblioteca não encontrada.');

  const counters: Counters = {
    found: 0,
    indexed: 0,
    updated: 0,
    inbox: 0,
    failed: 0,
    skipped: 0,
    unavailable: 0,
    restored: 0,
  };
  const offline: string[] = [];

  for (const [index, entry] of library.folders.entries()) {
    const label = `${entry.storageLocation.name}/${entry.relativePath}`;
    let folder: Folder | null = null;
    try {
      const locationPath = await guard.resolve(entry.storageLocation.path);
      const directory = await guard.resolveInside(locationPath, entry.relativePath);
      const trusted = await verifyFilesystem(prisma, guard, entry.storageLocation);
      if (trusted && (await inspectDirectory(directory)).readable) {
        folder = { storageLocationId: entry.storageLocationId, locationPath, directory };
      }
    } catch {
      folder = null;
    }

    // Pasta inacessível: não dá para afirmar que algum arquivo sumiu.
    if (!folder) {
      offline.push(label);
      continue;
    }
    const walk = await walkVideoFiles(folder.directory, folder.locationPath);
    counters.found += walk.files.length;
    counters.failed += walk.errors;
    for (const [position, file] of walk.files.entries()) {
      try {
        await indexFile(context, library, folder, file, counters);
      } catch (error) {
        if (error instanceof MediaError && error.code === 'FFMPEG_UNAVAILABLE') {
          throw new PermanentError(error.message);
        }
        counters.failed += 1;
        log('warn', 'Falha ao indexar arquivo', { libraryId, error: (error as Error).message });
      }
      if (position % 10 === 9) {
        await report(Math.floor(((index + position / walk.files.length) / library.folders.length) * 100));
      }
    }

    const prefix = entry.relativePath ? `${entry.relativePath}/` : '';
    const reconciled = await reconcileFiles(prisma, guard, {
      storageLocationId: entry.storageLocationId,
      ...(prefix ? { relativePath: { startsWith: prefix } } : {}),
      version: {
        OR: [{ mediaItem: { libraryId } }, { episode: { season: { series: { mediaItem: { libraryId } } } } }],
      },
    });
    counters.unavailable += reconciled.unavailable;
    counters.restored += reconciled.restored;
  }

  const result = json(counters);
  if (offline.length) {
    throw new PermanentError(`Pasta(s) indisponível(is): ${offline.join(', ')}. Nada foi apagado.`, result);
  }
  return result;
}
