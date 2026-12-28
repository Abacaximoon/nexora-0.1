import type { Prisma } from '@nexora/database';
import type { SessionUser } from '@nexora/shared';

export const userWithAccess = {
  role: { include: { permissions: { include: { permission: true } } } },
  preference: true,
} satisfies Prisma.UserInclude;

export type UserWithAccess = Prisma.UserGetPayload<{ include: typeof userWithAccess }>;

export function toSessionUser(user: UserWithAccess): SessionUser {
  const preference = user.preference;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: { id: user.role.id, name: user.role.name },
    permissions: user.role.permissions.map((entry) => entry.permission.code).sort(),
    // Ainda não há endpoint para servir avatares.
    avatarUrl: null,
    preferences: {
      language: preference?.language ?? 'pt-BR',
      theme: preference?.theme ?? 'dark',
      accentColor: preference?.accentColor ?? '#7c5cff',
      reduceMotion: preference?.reduceMotion ?? false,
      coverSize: preference?.coverSize ?? 'medium',
    },
  };
}
