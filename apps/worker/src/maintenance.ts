import {
  buildSuggestion,
  enqueueJob,
  json,
  publishJob,
  removeOrphanArtwork,
  resolveUpload,
  updateOpenInbox,
  uploadFiles,
} from '@nexora/catalog';
import type { Prisma } from '@nexora/database';
import { identify, MediaError, probeMedia, removeStaleTemporaries } from '@nexora/media';
import { rm } from 'node:fs/promises';
import { log, PermanentError, type Context } from './context';

export async function reprocessInbox(context: Context, inboxFileId: string): Promise<Prisma.InputJsonValue> {
  const { prisma, env, guard } = context;
  const item = await prisma.inboxFile.findUnique({
    where: { id: inboxFileId },
    include: { storageLocation: true, uploadSession: true, library: true },
  });
  if (!item) throw new PermanentError('Item da caixa de entrada não encontrado.');
  if (item.status === 'IMPORTED' || item.status === 'IGNORED') return json({ skipped: item.status });

  const fail = async (message: string): Promise<never> => {
    await updateOpenInbox(prisma, item.id, { status: 'NEEDS_REVIEW', error: message });
    throw new PermanentError(message);
  };
  const filename = item.originalFilename ?? item.relativePath.split('/').pop()!;

  let probe;
  try {
    const source = item.storageLocation
      ? await guard.resolveInside(item.storageLocation.path, item.relativePath)
      : resolveUpload(env.uploadsDir, item.uploadSession!.finalPath!);
    probe = await probeMedia(source, { ffprobePath: env.ffprobePath, fileName: filename });
  } catch (error) {
    if (error instanceof MediaError && error.code !== 'FFMPEG_UNAVAILABLE') return fail(error.message);
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fail('O arquivo não foi encontrado.');
    throw error;
  }

  const identification = identify(item.relativePath, item.library?.type ?? 'MIXED');
  // Relê as correções: o usuário pode ter editado durante a análise.
  const latest = await prisma.inboxFile.findUnique({ where: { id: item.id }, select: { suggestion: true } });
  const previous = latest?.suggestion as
    | { userEdits?: Record<string, unknown>; conflict?: string }
    | null
    | undefined;
  const duplicate = previous?.conflict === 'DUPLICATE';
  const updated = await updateOpenInbox(prisma, item.id, {
    probe: json(probe),
    // Um conflito de duplicata continua aguardando a decisão do usuário.
    ...(duplicate ? {} : { error: null }),
    status:
      !duplicate && identification.identity && identification.confidence >= 0.8 ? 'MATCHED' : 'NEEDS_REVIEW',
    suggestion: buildSuggestion({
      identification,
      probe,
      filename,
      relativePath: item.relativePath,
      libraryType: item.library?.type ?? null,
      userEdits: previous?.userEdits,
      conflict: duplicate ? 'DUPLICATE' : undefined,
    }),
  });
  // Importado ou ignorado enquanto o probe rodava.
  return json(updated ? { inboxFileId: item.id } : { skipped: 'CLOSED' });
}

async function expireUploads(context: Context): Promise<number> {
  const { prisma, env } = context;
  const stale = {
    status: { in: ['PENDING' as const, 'UPLOADING' as const] },
    expiresAt: { lt: new Date() },
  };
  const expired = await prisma.uploadSession.findMany({ where: stale, select: { id: true } });
  let cancelled = 0;
  for (const { id } of expired) {
    // Condicional: o upload pode ter sido concluído ou retomado depois da consulta.
    const { count } = await prisma.uploadSession.updateMany({
      where: { id, ...stale },
      data: { status: 'CANCELLED', error: 'Upload expirado.' },
    });
    if (!count) continue;
    cancelled += 1;
    // Só parciais; arquivos em .incoming e .trash nunca são apagados aqui.
    // Um arquivo preso (ex.: aberto no Windows) não interrompe o restante da limpeza.
    await rm(resolveUpload(env.uploadsDir, uploadFiles.partial(id)), { force: true }).catch((error: unknown) =>
      log('warn', 'Parcial expirado não removido', { uploadId: id, error: (error as Error).message }),
    );
  }
  return cancelled;
}

/** Republica jobs que o Redis perdeu e retoma uploads sem job (ex.: queda entre gravar e enfileirar). */
async function reconcileJobs(context: Context): Promise<number> {
  const { prisma, queue } = context;
  const olderThan = new Date(Date.now() - 30_000);
  const active = await prisma.processingJob.findMany({
    // METADATA pertence à fila da API, que recupera os próprios jobs.
    where: { type: { not: 'METADATA' }, status: { in: ['QUEUED', 'RUNNING'] }, createdAt: { lt: olderThan } },
    take: 500,
  });
  let recovered = 0;
  for (const job of active) {
    const queued = await queue.getJob(job.id);
    if (!queued) {
      await publishJob(queue, job);
      recovered += 1;
    } else if (await queued.isFailed()) {
      await prisma.processingJob.update({
        where: { id: job.id },
        data: {
          status: 'FAILED',
          dedupeKey: null,
          error: 'O processamento foi interrompido.',
          finishedAt: new Date(),
        },
      });
    }
  }

  const stuck = await prisma.uploadSession.findMany({
    where: { status: 'PROCESSING', updatedAt: { lt: olderThan } },
    select: { id: true },
  });
  for (const { id } of stuck) {
    const last = await prisma.processingJob.findFirst({
      where: { type: 'IMPORT', targetId: id },
      orderBy: { createdAt: 'desc' },
    });
    if (last?.status === 'FAILED') {
      await prisma.uploadSession.update({ where: { id }, data: { status: 'FAILED', error: last.error } });
    } else if (!last || last.status === 'COMPLETED' || last.status === 'CANCELLED') {
      await enqueueJob(prisma, queue, { type: 'IMPORT', targetId: id, payload: { uploadId: id } });
      recovered += 1;
    }
  }
  return recovered;
}

/** Só jobs encerrados; os ativos nunca são apagados. */
async function purgeJobs(context: Context): Promise<number> {
  const before = new Date(Date.now() - context.env.jobRetentionDays * 86_400_000);
  const { count } = await context.prisma.processingJob.deleteMany({
    where: {
      status: { in: ['COMPLETED', 'FAILED', 'CANCELLED'] },
      OR: [{ finishedAt: { lt: before } }, { finishedAt: null, createdAt: { lt: before } }],
    },
  });
  return count;
}

const TEMPORARY_MAX_AGE_MS = 24 * 3_600_000;

async function sweepTemporaries(context: Context): Promise<number> {
  const { prisma, env, guard } = context;
  const folders = await prisma.libraryFolder.findMany({ include: { storageLocation: true } });
  const directories = new Set([env.uploadsDir]);
  for (const folder of folders) {
    try {
      directories.add(await guard.resolveInside(folder.storageLocation.path, folder.relativePath));
    } catch {
      // Pasta inacessível ou fora das raízes: ignora.
    }
  }
  let removed = 0;
  for (const directory of directories) {
    removed += await removeStaleTemporaries(directory, TEMPORARY_MAX_AGE_MS);
  }
  return removed;
}

export async function cleanup(context: Context): Promise<void> {
  const expired = await expireUploads(context);
  const recovered = await reconcileJobs(context);
  const purged = await purgeJobs(context);
  const temporaries = await sweepTemporaries(context);
  const thumbnailsRemoved = await removeOrphanArtwork({ prisma: context.prisma, cacheDir: context.env.cacheDir });
  log('info', 'Limpeza concluída', { expired, recovered, purged, temporaries, thumbnailsRemoved });
}
