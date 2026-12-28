import type { Prisma } from '@nexora/database';
import type { SessionUser } from '@nexora/shared';
import { forbidden } from '../core/errors';
import { isAdministrator } from '../libraries/mappers';

/** Ninguém que não seja Administrator concede ou altera permissões que não possui. */
export function assertWithinActor(actor: SessionUser, codes: Iterable<string>): void {
  if (isAdministrator(actor)) return;
  const owned = new Set(actor.permissions);
  for (const code of codes) {
    if (!owned.has(code)) throw forbidden('Você não pode gerenciar permissões que não possui.');
  }
}

/** Serializa alterações que podem remover o último administrador. */
export async function lockAdministrators(db: Prisma.TransactionClient): Promise<void> {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nexora.administrators'))`;
}
