import {
  buildSuggestion,
  findAudioSidecars,
  findSidecars,
  inLibrary,
  json,
  lockCatalog,
  recentArtworkFailure,
  reconcileFiles,
  verifyFilesystem,
  versionNeedsArtwork,
  refreshPreferred,
  recalculateAvailability,
  registerMedia,
  toPosix,
  versionOwner,
  withDuplicates,
  writeTechnicalData,
  type Duplicate,
  type ExternalSubtitle,
} from '@nexora/catalog';
import type { Library, Prisma } from '@nexora/database';
import { normalizeSearchText } from '@nexora/shared';
import {
  computeSha256,
  identify,
  inspectDirectory,
  MediaError,
  probeMedia,
  walkVideoFiles,
  type Identity,
  type ProbeResult,
} from '@nexora/media';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { log, PermanentError, queueArtwork, queueMetadata, type Context, type Report } from './context';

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
  /** Faixas de áudio externas vistas; ainda não são reproduzidas. */
  externalAudio: number;
}

/** A cópia apontaria para a mesma obra ou episódio do arquivo já existente. */
function sameTarget(duplicate: Duplicate, identity: Identity): boolean {
  if (![duplicate.sortTitle, ...duplicate.aliases].includes(normalizeSearchText(identity.title))) return false;
  if (identity.kind === 'episode') {
    return duplicate.episode?.season === identity.season && duplicate.episode.number === identity.episode;
  }
  return (
    !duplicate.episode &&
    (!duplicate.year || !identity.year || [duplicate.year, duplicate.originalYear].includes(identity.year))
  );
}

/**
 * Parado na Caixa de entrada só porque o nome não era reconhecido? Sem erro, sem obra, sem correção
 * do usuário e fora do fluxo de envio, ele pode ser reavaliado quando o nome passa a ser entendido.
 */
function onlyUnrecognized(item: {
  status: string;
  error: string | null;
  mediaItemId: string | null;
  uploadSessionId: string | null;
  suggestion: Prisma.JsonValue;
}): boolean {
  const suggestion = item.suggestion as { userEdits?: unknown } | null;
  return (
    item.status === 'NEEDS_REVIEW' &&
    !item.error &&
    !item.mediaItemId &&
    !item.uploadSessionId &&
    !suggestion?.userEdits
  );
}

const gone = (file: string) =>
  stat(file).then(
    () => false,
    (error: NodeJS.ErrnoException) => error.code === 'ENOENT',
  );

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
  seriesMemo: Map<string, boolean>,
): Promise<void> {
  const { prisma, guard, env } = context;
  await guard.resolveInside(folder.locationPath, absolute);
  const info = await stat(absolute);
  if (Date.now() - info.mtimeMs < STILL_COPYING_MS) {
    counters.skipped += 1;
    return;
  }
  counters.externalAudio += (await findAudioSidecars(absolute)).length;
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
    /** Gera só o que falta, sem insistir no que acabou de falhar. */
    const backfillArtwork = async () => {
      if (!(await versionNeedsArtwork(prisma, version, env.cacheDir, seriesMemo))) return;
      if (!(await recentArtworkFailure(prisma, known.id))) await queueArtwork(context, known.id);
    };
    const sameContent =
      known.bytes === BigInt(info.size) && known.modifiedAt?.getTime() === info.mtime.getTime() && known.probe;
    const stored = version.subtitleTracks.flatMap((t) => (t.externalPath ? [t.externalPath] : [])).sort();
    const sameSubtitles = stored.join('\n') === subtitles.map((s) => s.externalPath).sort().join('\n');
    if (sameContent && sameSubtitles && known.availability === 'AVAILABLE') {
      await prisma.mediaFile.update({ where: { id: known.id }, data: { lastSeenAt: new Date() } });
      counters.skipped += 1;
      // Completa o acervo indexado antes de existirem miniaturas.
      await backfillArtwork();
      return;
    }
    const contentChanged =
      known.bytes !== BigInt(info.size) || known.modifiedAt?.getTime() !== info.mtime.getTime();
    const probe = sameContent ? (known.probe as unknown as ProbeResult) : await probeNow();
    const mediaItemId = version.mediaItemId ?? version.episode!.season.seriesId;
    await prisma.$transaction(async (tx) => {
      await lockCatalog(tx, library.id);
      // Conteúdo alterado: o hash antigo não pode valer para detectar duplicatas.
      if (!sameContent) await tx.mediaFile.update({ where: { id: known.id }, data: { checksum: null } });
      await writeTechnicalData(tx, known.id, version.id, fileData(probe));
      await refreshPreferred(tx, version.episodeId ? { episodeId: version.episodeId } : { mediaItemId });
      await recalculateAvailability(tx, [mediaItemId]);
    });
    counters.updated += 1;
    if (contentChanged) await queueArtwork(context, known.id, true);
    else await backfillArtwork();
    return;
  }

  const previous = await prisma.inboxFile.findUnique({ where: { storageLocationId_relativePath: key } });
  const identification = identify(toPosix(path.relative(folder.directory, absolute)), library.type);
  let reevaluate = false;
  if (previous) {
    const sameSize = previous.bytes === BigInt(info.size);
    // Um ignorado só volta se o arquivo mudou depois de ter sido ignorado.
    const keep =
      previous.status === 'IGNORED'
        ? sameSize && info.mtime <= previous.updatedAt
        : previous.status === 'NEEDS_REVIEW' && sameSize;
    // Só episódios: um nome de filme incerto continua aguardando o usuário.
    reevaluate = keep && identification.identity?.kind === 'episode' && onlyUnrecognized(previous);
    if (keep && !reevaluate) {
      counters.skipped += 1;
      return;
    }
  }

  let probe: ProbeResult | null = null;
  let problem: string | null = null;
  try {
    probe = await probeNow();
  } catch (error) {
    if (!(error instanceof MediaError) || error.code === 'FFMPEG_UNAVAILABLE') throw error;
    problem = error.message;
    counters.failed += 1;
  }

  let duplicateOf: string | null = null;
  let indexedFileId: string | null = null;
  let indexedItemId: string | null = null;
  if (probe && identification.identity) {
    const identity = identification.identity;
    let checksum: string | null = null;
    const query = {
      libraryId: library.id,
      bytes: info.size,
      own: key,
      checksum: async () => (checksum ??= await computeSha256(absolute)),
    };
    const outcome = await withDuplicates(prisma, guard, query, async (tx, duplicates) => {
      // Um envio duplicado pode ter desfeito a própria cópia enquanto ela era analisada.
      if (await gone(absolute)) return 'skipped' as const;
      if (reevaluate) {
        // Se o usuário mexeu no item durante a análise, a decisão dele vale.
        const current = await tx.inboxFile.findUnique({ where: { id: previous!.id } });
        if (!current || !onlyUnrecognized(current) || current.updatedAt.getTime() !== previous!.updatedAt.getTime()) {
          return 'skipped' as const;
        }
      }
      const same = duplicates.find((d) => sameTarget(d, identity));
      if (same) return { duplicateOf: same.mediaItemId };
      const result = await registerMedia(tx, library.id, identity, { ...fileData(probe), checksum });
      await tx.inboxFile.updateMany({
        where: key,
        data: { status: 'IMPORTED', mediaItemId: result.mediaItemId, error: null },
      });
      indexedFileId = result.fileId;
      indexedItemId = result.mediaItemId;
      return 'indexed' as const;
    });
    if (typeof outcome === 'string') {
      counters[outcome] += 1;
      // Só depois da transação confirmada: o job precisa encontrar o arquivo no banco.
      if (outcome === 'indexed' && indexedFileId) await queueArtwork(context, indexedFileId);
      if (outcome === 'indexed' && indexedItemId) await queueMetadata(context, indexedItemId);
      return;
    }
    duplicateOf = outcome.duplicateOf;
    problem = 'Um arquivo com o mesmo conteúdo já existe nesta biblioteca.';
  }

  const data = {
    libraryId: library.id,
    mediaItemId: duplicateOf,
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
      conflict: duplicateOf ? 'DUPLICATE' : undefined,
    }),
  };
  const queued = await prisma.$transaction(async (tx) => {
    await lockCatalog(tx, library.id);
    // Uma importação simultânea pode ter registrado ou desfeito este arquivo.
    if ((await gone(absolute)) || (await tx.mediaFile.findUnique({ where: { storageLocationId_relativePath: key } }))) {
      return false;
    }
    if (previous) {
      // Se o usuário mexeu no item durante a análise, a decisão dele vale.
      const { count } = await tx.inboxFile.updateMany({
        where: { id: previous.id, status: previous.status, updatedAt: previous.updatedAt },
        data: { ...data, trashedAt: null },
      });
      return count > 0;
    }
    await tx.inboxFile.upsert({
      where: { storageLocationId_relativePath: key },
      create: { ...key, ...data },
      update: {},
    });
    return true;
  });
  counters[queued ? 'inbox' : 'skipped'] += 1;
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
    externalAudio: 0,
  };
  const offline: string[] = [];
  const seriesMemo = new Map<string, boolean>();
  const reconcile = async (where: Prisma.MediaFileWhereInput) => {
    const reconciled = await reconcileFiles(prisma, guard, where);
    counters.unavailable += reconciled.unavailable;
    counters.restored += reconciled.restored;
  };
  const underFolder = (entry: { storageLocationId: string; relativePath: string }): Prisma.MediaFileWhereInput => ({
    storageLocationId: entry.storageLocationId,
    ...(entry.relativePath ? { relativePath: { startsWith: `${entry.relativePath}/` } } : {}),
  });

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
        await indexFile(context, library, folder, file, counters, seriesMemo);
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

    // Tudo sob a pasta, inclusive obras movidas logicamente para outra biblioteca.
    await reconcile(underFolder(entry));
  }

  // Obras desta biblioteca cujos arquivos estão em outras pastas (movidas sem copiar nada).
  const outside: Prisma.MediaFileWhereInput = {
    version: inLibrary(libraryId),
    ...(library.folders.length ? { NOT: { OR: library.folders.map(underFolder) } } : {}),
  };
  const locations = await prisma.mediaFile.findMany({
    where: outside,
    distinct: ['storageLocationId'],
    select: { storageLocation: true },
  });
  for (const { storageLocation } of locations) {
    // Sem confiar no sistema de arquivos, nada é marcado como ausente.
    const readable = await verifyFilesystem(prisma, guard, storageLocation)
      .then(async (ok) => ok && (await inspectDirectory(await guard.resolve(storageLocation.path))).readable)
      .catch(() => false);
    if (readable) await reconcile({ AND: [outside, { storageLocationId: storageLocation.id }] });
    else log('warn', 'Local de obras movidas indisponível', { libraryId, storageLocationId: storageLocation.id });
  }

  const result = json(counters);
  if (offline.length) {
    throw new PermanentError(`Pasta(s) indisponível(is): ${offline.join(', ')}. Nada foi apagado.`, result);
  }
  return result;
}
