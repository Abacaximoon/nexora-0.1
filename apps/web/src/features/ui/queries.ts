import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sessionKey, setupStatusKey } from '@/features/auth/session';
import { apiFetch } from '@/lib/api';
import type { PreferencesPatch, SessionUser, UiSettings, UiVariant } from '@/lib/types';

export const uiSettingsKey = ['admin', 'settings', 'ui'] as const;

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

export function useUiSettings() {
  return useQuery({
    queryKey: uiSettingsKey,
    queryFn: ({ signal }) => apiFetch<UiSettings>('/api/admin/settings/ui', { signal }),
  });
}

export function useSetDefaultUiVariant() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: { id: 'ui-default' },
    mutationFn: (defaultUiVariant: UiVariant) =>
      apiFetch<UiSettings>('/api/admin/settings/ui', { method: 'PATCH', body: { defaultUiVariant } }),
    onSuccess: async (settings) => {
      queryClient.setQueryData(uiSettingsKey, settings);
      // Quem segue o padrão (inclusive este usuário) muda junto.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: sessionKey }),
        queryClient.invalidateQueries({ queryKey: setupStatusKey }),
      ]);
    },
  });
}
