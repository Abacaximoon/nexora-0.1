import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import type { TmdbSettings } from '@/lib/types';

export const tmdbKey = ['admin', 'tmdb'] as const;

export const useTmdbSettings = () =>
  useQuery({
    queryKey: tmdbKey,
    queryFn: ({ signal }) => apiFetch<TmdbSettings>('/api/admin/tmdb', { signal }),
    staleTime: 0,
    // Só o lote em andamento precisa de acompanhamento.
    refetchInterval: (query) => (query.state.data?.activeJob ? 2_000 : false),
  });
