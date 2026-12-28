import type { QueueData } from '@nexora/catalog';
import type { AppEnv } from '@nexora/config';
import type { Prisma, PrismaClient } from '@nexora/database';
import type { PathGuard } from '@nexora/media';
import type { Queue } from 'bullmq';

export interface Context {
  env: AppEnv;
  prisma: PrismaClient;
  queue: Queue<QueueData>;
  guard: PathGuard;
}

export type Report = (percent: number) => Promise<void>;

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

export function payloadId(payload: Prisma.JsonValue, key: string): string {
  const value = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload[key] : null;
  if (typeof value !== 'string') throw new PermanentError('Dados do job inválidos.');
  return value;
}
