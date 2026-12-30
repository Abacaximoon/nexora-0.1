import type { Prisma, PrismaClient, ProcessingJob } from '@nexora/database';
import { Queue } from 'bullmq';
import type Redis from 'ioredis';
import { enqueueJob, METADATA_ENGINE_QUEUE_NAME, METADATA_QUEUE_NAME, type QueueData } from './jobs';

/** `ExternalMetadata.provider` e chave em `ServerSetting` das preferências. */
export const TMDB = 'tmdb';
export const TVMAZE = 'tvmaze';
export const PROVIDERS: string[] = [TMDB, TVMAZE];

/** Fornecedor de um job de informações; sem o campo, é o TMDB. */
export const providerOf = (payload: unknown): 'tmdb' | 'tvmaze' =>
  (payload as { provider?: unknown } | null | undefined)?.provider === TVMAZE ? TVMAZE : TMDB;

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

export async function readTmdbPreferences(
  db: Pick<PrismaClient, 'serverSetting'>,
  key: string = TMDB,
): Promise<TmdbPreferences> {
  // Cada fornecedor tem o próprio registro: o consentimento de um nunca vale para o outro.
  const row = await db.serverSetting.findUnique({ where: { key } });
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

const object = (value: Prisma.JsonValue | undefined): Prisma.JsonObject =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

/**
 * Título e ano anteriores à troca por um fornecedor: novos arquivos continuam encontrando a mesma
 * obra.
 */
export function externalAliases(rows: { payload: Prisma.JsonValue }[]): {
  aliases: string[];
  originalYear: number | null;
} {
  const values = rows.map((row) => object(row.payload));
  const aliases = values.flatMap((value) =>
    Array.isArray(value.aliases) ? value.aliases.filter((a): a is string => typeof a === 'string') : [],
  );
  const year = values.map((value) => object(value.original).year).find((entry) => typeof entry === 'number');
  return { aliases: [...new Set(aliases)], originalYear: typeof year === 'number' ? year : null };
}

/** Obra com este título, atual ou anterior. */
export const titled = (sortTitle: string): Prisma.MediaItemWhereInput => ({
  OR: [
    { sortTitle },
    {
      externalMetadata: {
        some: { provider: { in: PROVIDERS }, payload: { path: ['aliases'], array_contains: [sortTitle] } },
      },
    },
  ],
});

/** O que o usuário pediu, guardado no job para uma repetição aplicar a mesma coisa. */
export interface MetadataRequest {
  /** Vínculo pedido (ex.: "movie:550"); null quando é só "atualizar". */
  requested: string | null;
  requestedAt: string;
}

/** O pedido do usuário neste job; undefined em jobs automáticos. */
export function metadataRequest(payload: unknown): MetadataRequest | undefined {
  const { requested, requestedAt } = (payload ?? {}) as Partial<MetadataRequest>;
  if (typeof requestedAt !== 'string') return undefined;
  return { requested: typeof requested === 'string' ? requested : null, requestedAt };
}

/**
 * Pede o enriquecimento de uma obra. Um job já em execução pode ter lido o estado antigo: ele libera
 * a chave e ganha um sucessor.
 */
export async function enqueueMetadataJob(
  prisma: PrismaClient,
  queue: Queue<QueueData>,
  itemId: string,
  request?: MetadataRequest,
  provider: 'tmdb' | 'tvmaze' = TMDB,
): Promise<{ job: ProcessingJob; created: boolean }> {
  // Jobs do TMDB seguem sem o campo, como antes.
  const base = { itemId, ...(provider === TVMAZE ? { provider } : {}) };
  let payload = { ...base, ...request };
  const enqueue = () => enqueueJob(prisma, queue, { type: 'METADATA', targetId: itemId, payload });
  let result = await enqueue();
  for (let attempt = 0; !result.created && result.job.status === 'RUNNING' && attempt < 3; attempt += 1) {
    // Sem pedido novo, o sucessor herda o do job que ainda está rodando.
    if (!request) payload = { ...base, ...metadataRequest(result.job.payload) };
    await prisma.processingJob.updateMany({
      where: { id: result.job.id, status: 'RUNNING', dedupeKey: result.job.dedupeKey },
      data: { dedupeKey: null },
    });
    result = await enqueue();
  }
  // Job reaproveitado: passa a guardar o pedido mais novo, que é o que ele vai aplicar.
  if (!result.created && request) {
    await prisma.processingJob.updateMany({ where: { id: result.job.id }, data: { payload } });
  }
  return result;
}

/**
 * Fornecedor do automático desta obra, ou null. O TMDB (em português) vem primeiro; o TVmaze só
 * atende séries, e quem já está vinculada continua no próprio fornecedor.
 */
async function autoProvider(prisma: PrismaClient, itemId: string): Promise<'tmdb' | 'tvmaze' | null> {
  const [tmdb, tvmaze] = await Promise.all([readTmdbPreferences(prisma), readTmdbPreferences(prisma, TVMAZE)]);
  const first = tmdb.autoEnrich ? TMDB : null;
  if (!tvmaze.autoEnrich) return first;
  const item = await prisma.mediaItem.findUnique({
    where: { id: itemId },
    select: { type: true, externalMetadata: { select: { provider: true, payload: true } } },
  });
  if (item?.type !== 'SERIES') return first;
  const held = item.externalMetadata.find((row) =>
    ['MATCHED', 'PENDING'].includes(object(row.payload).status as string),
  )?.provider;
  if (held) return held === TVMAZE ? TVMAZE : first;
  return first ?? TVMAZE;
}

/** Mídia nova: só com consentimento e a opção automática ligada. `engineQueue` inclui o motor. */
export async function enqueueAutoMetadata(
  prisma: PrismaClient,
  queue: Queue<QueueData>,
  itemId: string,
  engineQueue?: Queue<QueueData>,
): Promise<boolean> {
  const provider = await autoProvider(prisma, itemId);
  if (provider) await enqueueMetadataJob(prisma, queue, itemId, undefined, provider);
  if (!engineQueue || !(await readEnginePreferences(prisma)).autoIdentify) return provider !== null;
  await enqueueEngineJob(prisma, engineQueue, { targetId: itemId, payload: { mode: 'auto', itemId } });
  return true;
}

// ---------------------------------------------------------------- motor de metadados

export function createMetadataEngineQueue(connection: Redis): Queue<QueueData> {
  const queue = new Queue<QueueData>(METADATA_ENGINE_QUEUE_NAME, { connection });
  queue.on('error', () => undefined);
  return queue;
}

export async function readEnginePreferences(
  db: Pick<PrismaClient, 'serverSetting'>,
): Promise<{ consent: boolean; autoIdentify: boolean }> {
  const row = await db.serverSetting.findUnique({ where: { key: 'metadata.engine' } });
  const value = object(row?.value);
  const consent = value.consent === true;
  return { consent, autoIdentify: consent && value.autoIdentify === true };
}

/** Pedido feito por uma pessoa (e não pelo scan ou pela manutenção). */
export function isManualEngineRequest(payload: unknown): boolean {
  const { mode, automatic } = (payload ?? {}) as { mode?: unknown; automatic?: unknown };
  return automatic !== true && (mode === 'identify' || mode === 'refresh' || mode === 'grouping');
}

/**
 * Enfileira um pedido do motor. Um job em execução libera a chave e ganha um sucessor; um job na fila
 * passa a levar o pedido mais novo. Um pedido automático nunca passa por cima de um manual, e o lote
 * não ganha sucessor.
 */
export async function enqueueEngineJob(
  prisma: PrismaClient,
  queue: Queue<QueueData>,
  request: { targetId: string; payload: object },
): Promise<{ job: ProcessingJob; created: boolean }> {
  const payload = { ...request.payload, engine: 'v2' } as Prisma.JsonObject;
  const enqueue = () => enqueueJob(prisma, queue, { type: 'METADATA', targetId: request.targetId, payload });
  let result = await enqueue();
  if (request.targetId === 'bulk') return result;
  for (let attempt = 0; !result.created && attempt < 3; attempt += 1) {
    const { id, status, dedupeKey } = result.job;
    if (!isManualEngineRequest(payload) && isManualEngineRequest(result.job.payload)) return result;
    if (status === 'QUEUED') {
      // Condicional: se o processador acabou de assumir o job, ele pode já ter lido o pedido antigo.
      const { count } = await prisma.processingJob.updateMany({ where: { id, status: 'QUEUED' }, data: { payload } });
      if (count) return { job: { ...result.job, payload }, created: false };
    } else {
      await prisma.processingJob.updateMany({
        where: { id, status: 'RUNNING', dedupeKey },
        data: { dedupeKey: null },
      });
    }
    result = await enqueue();
  }
  return result;
}
