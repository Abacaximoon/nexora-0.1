import { Prisma, type PrismaClient, type ProcessingJob, type ProcessingJobType } from '@nexora/database';
import { Queue } from 'bullmq';
import Redis from 'ioredis';

export const QUEUE_NAME = 'nexora';
/** Informações externas: processada só pela API, que é quem tem acesso à internet. */
export const METADATA_QUEUE_NAME = 'nexora-metadata';
/** Motor de metadados: também consumida só pela API. */
export const METADATA_ENGINE_QUEUE_NAME = 'nexora-metadata-engine';
export const MAX_ATTEMPTS = 3;

export const JOB_NAMES = {
  IMPORT: 'import-upload',
  SCAN: 'scan-library',
  PROBE: 'reprocess-inbox',
  CLEANUP: 'cleanup',
  THUMBNAIL: 'thumbnail',
  METADATA: 'metadata',
} as const;

/**
 * No BullMQ, jobs sem prioridade passam à frente dos priorizados: assim milhares de miniaturas
 * não atrasam envios, scans nem reanálises.
 */
const LOW_PRIORITY = 10;

export interface QueueData {
  processingJobId?: string;
}

export class QueueUnavailableError extends Error {
  constructor() {
    super('A fila de processamento está indisponível.');
  }
}

export const redisConnection = (url: string) => {
  const connection = new Redis(url, { maxRetriesPerRequest: null });
  connection.on('error', () => undefined);
  return connection;
};

export function createQueue(connection: Redis): Queue<QueueData> {
  const queue = new Queue<QueueData>(QUEUE_NAME, { connection });
  queue.on('error', () => undefined);
  return queue;
}

function withTimeout<T>(promise: Promise<T>, ms = 5000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new QueueUnavailableError()), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export async function publishJob(queue: Queue<QueueData>, job: Pick<ProcessingJob, 'id' | 'type'>): Promise<void> {
  const name = JOB_NAMES[job.type as keyof typeof JOB_NAMES];
  await withTimeout(
    queue.add(
      name,
      { processingJobId: job.id },
      {
        jobId: job.id,
        ...(job.type === 'THUMBNAIL' ? { priority: LOW_PRIORITY } : {}),
        attempts: MAX_ATTEMPTS,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 500 },
      },
    ),
  );
}

export interface JobRequest {
  type: ProcessingJobType;
  targetId: string;
  payload: Prisma.InputJsonValue;
}

/** Cada fornecedor de informações tem os próprios jobs: um pedido não é absorvido pelo do outro. */
export function dedupeKeyOf({ type, targetId, payload }: JobRequest): string {
  const { provider, engine } = (payload ?? {}) as { provider?: unknown; engine?: unknown };
  // No motor, `provider` é o provedor escolhido: o que separa os pedidos é a própria obra.
  if (engine === 'v2') return `${type}:engine:${targetId}`;
  return `${type}:${provider === 'tvmaze' ? 'tvmaze:' : ''}${targetId}`;
}

/** Cria o ProcessingJob e publica. Se já houver um ativo para o mesmo alvo, devolve-o. */
export async function enqueueJob(
  prisma: PrismaClient,
  queue: Queue<QueueData>,
  request: JobRequest,
): Promise<{ job: ProcessingJob; created: boolean }> {
  const dedupeKey = dedupeKeyOf(request);
  let job: ProcessingJob;
  try {
    job = await prisma.processingJob.create({ data: { ...request, dedupeKey } });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    const active = await prisma.processingJob.findUnique({ where: { dedupeKey } });
    // O job ativo terminou entre as duas consultas: tenta de novo.
    if (!active) return enqueueJob(prisma, queue, request);
    return { job: active, created: false };
  }
  try {
    await publishJob(queue, job);
  } catch {
    await prisma.processingJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED',
        dedupeKey: null,
        error: 'Não foi possível enfileirar (Redis indisponível).',
        finishedAt: new Date(),
      },
    });
    throw new QueueUnavailableError();
  }
  return { job, created: true };
}
