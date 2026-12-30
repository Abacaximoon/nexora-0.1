import {
  createMetadataEngineQueue,
  createMetadataQueue,
  createQueue,
  ensureUploadDirs,
  JOB_NAMES,
  MAX_ATTEMPTS,
  QUEUE_NAME,
  redisConnection,
  type QueueData,
} from '@nexora/catalog';
import { APP_VERSION, loadEnv } from '@nexora/config';
import { PrismaClient, type ProcessingJob } from '@nexora/database';
import { PathGuard } from '@nexora/media';
import { UnrecoverableError, Worker, type Job } from 'bullmq';
import { log, payloadFlag, payloadId, PermanentError, type Context, type Report } from './context';
import { importUpload } from './import-upload';
import { cleanup, reprocessInbox } from './maintenance';
import { scanLibrary } from './scan-library';
import { generateArtwork } from './thumbnails';

function run(context: Context, job: ProcessingJob, report: Report) {
  switch (job.type) {
    case 'IMPORT':
      return importUpload(context, payloadId(job.payload, 'uploadId'), report);
    case 'SCAN':
      return scanLibrary(context, payloadId(job.payload, 'libraryId'), report);
    case 'PROBE':
      return reprocessInbox(context, payloadId(job.payload, 'inboxFileId'));
    case 'THUMBNAIL':
      return generateArtwork(context, payloadId(job.payload, 'fileId'), payloadFlag(job.payload, 'force'));
    default:
      throw new PermanentError('Tipo de job ainda não suportado.');
  }
}

async function process_(context: Context, queued: Job<QueueData>): Promise<void> {
  const { prisma } = context;
  if (queued.name === JOB_NAMES.CLEANUP) return cleanup(context);

  const id = queued.data.processingJobId;
  if (!id) return;
  const attempt = queued.attemptsMade + 1;
  // Jobs cancelados ou já encerrados no banco não são executados.
  const claimed = await prisma.processingJob.updateMany({
    where: { id, status: { in: ['QUEUED', 'RUNNING'] } },
    data: { status: 'RUNNING', attempts: attempt, startedAt: new Date(), error: null },
  });
  if (!claimed.count) return;
  const job = await prisma.processingJob.findUniqueOrThrow({ where: { id } });
  log('info', 'Job iniciado', { jobId: id, type: job.type, attempt });

  try {
    const result = await run(context, job, async (progress) => {
      await prisma.processingJob.update({ where: { id }, data: { progress } });
    });
    await prisma.processingJob.update({
      where: { id },
      data: { status: 'COMPLETED', progress: 100, result, dedupeKey: null, finishedAt: new Date() },
    });
    log('info', 'Job concluído', { jobId: id });
  } catch (error) {
    const permanent = error instanceof PermanentError;
    const final = permanent || attempt >= (queued.opts.attempts ?? MAX_ATTEMPTS);
    // Mensagens inesperadas podem conter caminhos: ficam só no log.
    const message = permanent ? error.message : 'Falha inesperada no processamento. Consulte os logs do worker.';
    log('error', 'Job falhou', { jobId: id, attempt, final, error: (error as Error).message });
    await prisma.processingJob.update({
      where: { id },
      data: final
        ? {
            status: 'FAILED',
            error: message,
            dedupeKey: null,
            finishedAt: new Date(),
            ...(permanent && error.result !== undefined ? { result: error.result } : {}),
          }
        : { status: 'QUEUED', error: message },
    });
    if (final && job.type === 'IMPORT') {
      await prisma.uploadSession.updateMany({
        where: { id: payloadId(job.payload, 'uploadId'), status: 'PROCESSING' },
        data: { status: 'FAILED', error: message },
      });
    }
    throw permanent ? new UnrecoverableError(message) : error;
  }
}

async function main(): Promise<void> {
  const env = loadEnv();
  await ensureUploadDirs(env.uploadsDir);
  const prisma = new PrismaClient({ datasourceUrl: env.databaseUrl });
  const connection = redisConnection(env.redisUrl);
  const queue = createQueue(connection);
  const metadataQueue = createMetadataQueue(connection);
  const engineQueue = createMetadataEngineQueue(connection);
  const context: Context = { env, prisma, queue, metadataQueue, engineQueue, guard: new PathGuard(env.mediaRoots) };

  const worker = new Worker<QueueData>(QUEUE_NAME, (job) => process_(context, job), {
    connection,
    concurrency: env.workerConcurrency,
  });
  worker.on('error', (error) => log('warn', 'Erro na fila', { error: error.message }));

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    log('info', 'Encerrando', { signal });
    try {
      await worker.close();
      await queue.close();
      await metadataQueue.close();
      await engineQueue.close();
      await prisma.$disconnect();
      connection.disconnect();
    } catch (error) {
      log('error', 'Falha ao encerrar', { error: (error as Error).message });
      process.exit(1);
    }
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await worker.waitUntilReady();
  log('info', 'Worker pronto', { version: APP_VERSION, concurrency: env.workerConcurrency });
  try {
    await queue.upsertJobScheduler('cleanup', { every: 3_600_000 }, { name: JOB_NAMES.CLEANUP });
    await cleanup(context);
  } catch (error) {
    log('warn', 'Limpeza inicial falhou', { error: (error as Error).message });
  }
}

main().catch((error: unknown) => {
  log('error', 'Worker não iniciou', { error: (error as Error).message });
  process.exit(1);
});
