import type { Prisma } from '@nexora/database';
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_UI_VARIANT,
  UI_VARIANTS,
  type SessionUser,
  type UiVariant,
  type UserPreferences,
} from '@nexora/shared';

export const userWithAccess = {
  role: { include: { permissions: { include: { permission: true } } } },
  preference: true,
} satisfies Prisma.UserInclude;

export type UserWithAccess = Prisma.UserGetPayload<{ include: typeof userWithAccess }>;

export const UI_DEFAULT_KEY = 'ui.defaultVariant';

/** Default antigo da coluna, nunca oferecido pela interface: é lido como o padrão atual, sem alterar o banco. */
const LEGACY_DEFAULT_ACCENT = '#7c5cff';

export function toPreferences(
  preference: UserWithAccess['preference'],
  serverDefault: UiVariant,
): UserPreferences {
  const accent = preference?.accentColor;
  return {
    language: preference?.language ?? 'pt-BR',
    theme: preference?.theme ?? 'dark',
    accentColor: !accent || accent.toLowerCase() === LEGACY_DEFAULT_ACCENT ? DEFAULT_ACCENT_COLOR : accent,
    reduceMotion: preference?.reduceMotion ?? false,
    coverSize: preference?.coverSize ?? 'medium',
    uiVariant: preference?.uiVariant ?? serverDefault,
    uiVariantOverride: preference?.uiVariant ?? null,
    defaultLibraryId: preference?.defaultLibraryId ?? null,
    hideEmptySystemLibrary: preference?.hideEmptySystemLibrary ?? false,
    duplicatePolicy: preference?.duplicatePolicy ?? 'REVIEW',
  };
}

export const asUiVariant = (value: unknown): UiVariant =>
  UI_VARIANTS.find((variant) => variant === value) ?? DEFAULT_UI_VARIANT;

export async function defaultUiVariant(db: Prisma.TransactionClient): Promise<UiVariant> {
  const setting = await db.serverSetting.findUnique({ where: { key: UI_DEFAULT_KEY } });
  return asUiVariant(setting?.value);
}

/** Só consulta o padrão do servidor quando o usuário não escolheu uma interface. */
export async function loadSessionUser(db: Prisma.TransactionClient, user: UserWithAccess): Promise<SessionUser> {
  return toSessionUser(user, user.preference?.uiVariant ?? (await defaultUiVariant(db)));
}

export function toSessionUser(user: UserWithAccess, serverDefault: UiVariant): SessionUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: { id: user.role.id, name: user.role.name },
    permissions: user.role.permissions.map((entry) => entry.permission.code).sort(),
    // Ainda não há endpoint para servir avatares.
    avatarUrl: null,
    preferences: toPreferences(user.preference, serverDefault),
  };
}
