import type { Prisma } from '@nexora/database';
import { ADMINISTRATOR_ROLE, type SessionUser } from '@nexora/shared';

export const isAdministrator = (user: SessionUser) => user.role.name === ADMINISTRATOR_ROLE;

export const can = (user: SessionUser, permission: string) => user.permissions.includes(permission);

/** Administrator vê tudo; os demais, o que o papel recebeu em LibraryAccess. */
export const visibleLibraries = (user: SessionUser): Prisma.LibraryWhereInput =>
  isAdministrator(user) ? {} : { access: { some: { roleId: user.role.id } } };

/** Restrição de obras acessíveis. Controle parental por classificação fica para a Etapa 7. */
export const visibleItems = (user: SessionUser): Prisma.MediaItemWhereInput => ({
  library: visibleLibraries(user),
});
