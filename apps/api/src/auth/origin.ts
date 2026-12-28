import type { AppEnv } from '../core/env';

export function isAllowedOrigin(
  origin: string,
  host: string | undefined,
  env: Pick<AppEnv, 'publicUrl' | 'corsOrigins'>,
): boolean {
  if (origin === env.publicUrl || env.corsOrigins.includes(origin)) return true;
  try {
    return new URL(origin).host === host?.toLowerCase();
  } catch {
    return false;
  }
}
