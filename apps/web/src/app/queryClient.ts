import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { sessionKey } from '@/features/auth/session';
import { ApiError } from '@/lib/api';

export function createQueryClient(): QueryClient {
  // Sessão expirada em qualquer chamada devolve o usuário ao login.
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.status === 401 && client.getQueryData(sessionKey)) {
      client.setQueryData(sessionKey, null);
    }
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (failures, error) => {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
          return failures < 2;
        },
      },
      mutations: { retry: false },
    },
  });
  return client;
}
