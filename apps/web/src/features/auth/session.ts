import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch } from '@/lib/api';
import type { SessionUser, SetupStatus } from '@/lib/types';

export const setupStatusKey = ['setup', 'status'] as const;
export const sessionKey = ['auth', 'me'] as const;
/** Marca uma saída pedida pelo usuário (diferente de uma sessão expirada). */
export const signedOutKey = ['auth', 'signedOut'] as const;

/** Mantém o assistente na tela enquanto ele mostra algo que só existe uma vez (a senha de teste). */
export const setupHoldKey = ['setup', 'hold'] as const;

export function useSetupHold(): boolean {
  return useQuery({ queryKey: setupHoldKey, queryFn: () => false, enabled: false, initialData: false }).data;
}

export function useSetupStatus() {
  return useQuery({
    queryKey: setupStatusKey,
    queryFn: ({ signal }) => apiFetch<SetupStatus>('/api/setup/status', { signal }),
  });
}

/** `null` significa "sem sessão"; outros erros continuam sendo erros. */
export function useSession() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: async ({ signal }) => {
      try {
        const { user } = await apiFetch<{ user: SessionUser }>('/api/auth/me', { signal });
        return user;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
  });
}

/** Usuário garantido: só usar dentro das rotas autenticadas. */
export function useCurrentUser(): SessionUser {
  const { data } = useSession();
  if (!data) throw new Error('Sessão ausente');
  return data;
}

export function useCan() {
  const { data } = useSession();
  return (permission: string) => data?.permissions.includes(permission) ?? false;
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string; deviceName?: string }) =>
      apiFetch<{ user: SessionUser }>('/api/auth/login', { method: 'POST', body }),
    onSuccess: ({ user }) => {
      queryClient.setQueryData(signedOutKey, false);
      queryClient.setQueryData(sessionKey, user);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>('/api/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      queryClient.setQueryData(signedOutKey, true);
      queryClient.setQueryData(sessionKey, null);
      // Nenhum dado do usuário anterior deve sobrar no cache.
      queryClient.removeQueries({
        predicate: ({ queryKey }) => queryKey[0] !== 'auth' && queryKey[0] !== 'setup',
      });
    },
  });
}
