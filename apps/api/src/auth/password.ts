import { passwordProblem } from '@nexora/shared';
import * as argon2 from 'argon2';
import { badRequest } from '../core/errors';

// OWASP: Argon2id com pelo menos 19 MiB e 2 iterações; usamos margem acima disso.
const OPTIONS = { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 } as const;

/** Cada hash usa 64 MiB: limitar a concorrência evita estourar a RAM com logins simultâneos. */
export class Semaphore {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(public limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active < this.limit) this.active += 1;
    else await new Promise<void>((resolve) => this.waiting.push(resolve));
    try {
      return await task();
    } finally {
      // A vaga passa direto para o próximo da fila.
      const next = this.waiting.shift();
      if (next) next();
      else this.active -= 1;
    }
  }
}

const argon = new Semaphore(2);

export function setArgon2Concurrency(limit: number): void {
  argon.limit = limit;
}

export function assertStrongPassword(password: string): void {
  const problem = passwordProblem(password);
  if (problem) throw badRequest('WEAK_PASSWORD', problem);
}

export function hashPassword(password: string): Promise<string> {
  return argon.run(() => argon2.hash(password, OPTIONS));
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon.run(() => argon2.verify(hash, password));
  } catch {
    return false;
  }
}
