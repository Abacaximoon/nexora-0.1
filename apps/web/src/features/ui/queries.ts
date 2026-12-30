import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sessionKey } from '@/features/auth/session';
import { apiFetch } from '@/lib/api';
import type { PreferencesPatch, SessionUser } from '@/lib/types';

/** Preferências do próprio usuário; `null` volta a seguir o padrão. */
export function useUpdatePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    // Em série (todas as preferências): a última escolha é a que fica.
    scope: { id: 'preferences' },
    mutationFn: (patch: PreferencesPatch) =>
      apiFetch<{ user: SessionUser }>('/api/auth/preferences', { method: 'PATCH', body: patch }),
    onSuccess: ({ user }) => queryClient.setQueryData(sessionKey, user),
  });
}
