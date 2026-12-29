import type { Prisma, PrismaClient, ProcessingJob } from '@nexora/database';
import { Queue } from 'bullmq';
import type Redis from 'ioredis';
import { enqueueJob, METADATA_QUEUE_NAME, type QueueData } from './jobs';

/** `ExternalMetadata.provider` e chave em `ServerSetting` das preferências. */
export const TMDB = 'tmdb';

export function createMetadataQueue(connection: Redis): Queue<QueueData> {
  const queue = new Queue<QueueData>(METADATA_QUEUE_NAME, { connection });
  queue.on('error', () => undefined);
  return queue;
}

export interface TmdbPreferences {
  consent: boolean;
  consentedAt: string | null;
  consentedBy: string | null;
  autoEnrich: boolean;
  lastError: string | null;
}

export async function readTmdbPreferences(db: Pick<PrismaClient, 'serverSetting'>): Promise<TmdbPreferences> {
  const row = await db.serverSetting.findUnique({ where: { key: TMDB } });
  const value = (row?.value ?? {}) as Partial<TmdbPreferences>;
  const text = (entry: unknown) => (typeof entry === 'string' ? entry : null);
  const consent = value.consent === true;
  return {
    consent,
    consentedAt: consent ? text(value.consentedAt) : null,
    consentedBy: consent ? text(value.consentedBy) : null,
    autoEnrich: consent && value.autoEnrich === true,
    lastError: text(value.lastError),
  };
}

/** Títulos anteriores à troca pelo TMDB: novos arquivos continuam encontrando a mesma obra. */
export function tmdbAliases(payload: Prisma.JsonValue | undefined): { aliases: string[]; originalYear: number | null } {
  const value = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const aliases = Array.isArray(value.aliases) ? value.aliases.filter((a): a is string => typeof a === 'string') : [];
  const original = value.original;
  const year = original && typeof original === 'object' && !Array.isArray(original) ? original.year : null;
  return { aliases, originalYear: typeof year === 'number' ? year : null };
}

/** Obra com este título, atual ou anterior. */
export const titled = (sortTitle: string): Prisma.MediaItemWhereInput => ({
  OR: [
    { sortTitle },
    { externalMetadata: { some: { provider: TMDB, payload: { path: ['aliases'], array_contains: [sortTitle] } } } },
  ],
});

/**
 * Pede o enriquecimento de uma obra. Um job já em execução pode ter lido o estado antigo: ele libera
 * a chave e ganha um sucessor.
 */
export async function enqueueMetadataJob(
  prisma: PrismaClient,
  queue: Queue<QueueData>,
  itemId: string,
): Promise<{ job: ProcessingJob; created: boolean }> {
  const request = { type: 'METADATA' as const, targetId: itemId, payload: { itemId } };
  let result = await enqueueJob(prisma, queue, request);
  for (let attempt = 0; !result.created && result.job.status === 'RUNNING' && attempt < 3; attempt += 1) {
    await prisma.processingJob.updateMany({
      where: { id: result.job.id, status: 'RUNNING', dedupeKey: result.job.dedupeKey },
      data: { dedupeKey: null },
    });
    result = await enqueueJob(prisma, queue, request);
  }
  return result;
}

/** Mídia nova: só com consentimento e a opção automática ligada. */
export async function enqueueAutoMetadata(
  prisma: PrismaClient,
  queue: Queue<QueueData>,
  itemId: string,
): Promise<boolean> {
  if (!(await readTmdbPreferences(prisma)).autoEnrich) return false;
  await enqueueMetadataJob(prisma, queue, itemId);
  return true;
}
