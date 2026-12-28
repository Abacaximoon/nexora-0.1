import { useSession, useSetupStatus } from '@/features/auth/session';
import { effectiveVariant } from '@/features/auth/usePreferences';

export function useIsBeta(): boolean {
  const { data: user } = useSession();
  return effectiveVariant(user, useSetupStatus().data?.defaultUiVariant) === 'BETA';
}
