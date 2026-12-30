import { enqueueArtworkJob, enqueueAutoMetadata, type QueueData } from '@nexora/catalog';
import type { AppEnv } from '@nexora/config';
import type { Prisma, PrismaClient } from '@nexora/database';
import type { PathGuard } from '@nexora/media';
import type { Queue } from 'bullmq';

export interface Context {
  env: AppEnv;
  prisma: PrismaClient;
  queue: Queue<QueueData>;
  /** Consumida pela API. */
  metadataQueue: Queue<QueueData>;
  /** Motor de metadados, também consumida pela API. */
  engineQueue?: Queue<QueueData>;
  guard: PathGuard;
}

export type Report = (percent: number) => Promise<void>;

/** Miniaturas são acessórias: falha ao enfileirar nunca derruba o scan nem a importação. */
export async function queueArtwork({ prisma, queue }: Context, fileId: string, force = false): Promise<void> {
  try {
    await enqueueArtworkJob(prisma, queue, fileId, force);
  } catch (error) {
    log('warn', 'Miniatura não enfileirada', { fileId, error: (error as Error).message });
  }
}

/** Informações externas também são acessórias. */
export async function queueMetadata(
  { prisma, metadataQueue, engineQueue }: Context,
  mediaItemId: string,
): Promise<void> {
  try {
    await enqueueAutoMetadata(prisma, metadataQueue, mediaItemId, engineQueue);
  } catch (error) {
    log('warn', 'Informações não enfileiradas', { mediaItemId, error: (error as Error).message });
  }
}

/** Falha que não adianta repetir. */
export class PermanentError extends Error {
  constructor(
    message: string,
    readonly result?: Prisma.InputJsonValue,
  ) {
    super(message);
  }
}

export function log(level: 'info' | 'warn' | 'error', msg: string, extra: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg, ...extra });
  (level === 'error' ? console.error : console.log)(line);
}

export function payloadFlag(payload: Prisma.JsonValue, key: string): boolean {
  return Boolean(payload && typeof payload === 'object' && !Array.isArray(payload) && payload[key] === true);
}

export function payloadId(payload: Prisma.JsonValue, key: string): string {
  const value = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload[key] : null;
  if (typeof value !== 'string') throw new PermanentError('Dados do job inválidos.');
  return value;
}
