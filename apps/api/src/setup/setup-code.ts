import { createHash, randomInt, timingSafeEqual } from 'node:crypto';

/** Sem 0/O, 1/I/L: o código é lido no log e digitado à mão. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const GROUPS = 3;
const GROUP_SIZE = 4;

function generate(): string {
  const group = () => Array.from({ length: GROUP_SIZE }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return Array.from({ length: GROUPS }, group).join('-');
}

const digest = (code: string) =>
  createHash('sha256').update(code.replace(/[^a-z0-9]/gi, '').toUpperCase()).digest();

/** Código que protege o primeiro acesso. Vive só na memória: reiniciar o servidor gera outro. */
export class SetupCode {
  readonly value: string | null;

  constructor(configured: string | null) {
    this.value = configured === 'auto' ? generate() : configured;
  }

  /** Hífens, espaços e maiúsculas não importam. */
  accepts(given: unknown): boolean {
    if (this.value === null) return true;
    return typeof given === 'string' && given.length <= 200 && timingSafeEqual(digest(given), digest(this.value));
  }
}
