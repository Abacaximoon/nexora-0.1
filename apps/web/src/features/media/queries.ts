import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/api';
import type {
  EpisodeDetail,
  HistoryItem,
  HomeResponse,
  MediaCardData,
  MediaDetail,
  Paged,
  SearchParams,
} from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { updateCardsOptimistically } from './cardCache';

export const mediaKey = (id: string) => ['media', id] as const;
export const episodeKey = (id: string) => ['episode', id] as const;

/** Depois de qualquer mutação que mude cards, progresso ou metadados. */
export function invalidateCatalog(client: QueryClient) {
  return Promise.all(
    ['home', 'search', 'me', 'media', 'episode', 'libraries'].map((key) =>
      client.invalidateQueries({ queryKey: [key] }),
    ),
  );
}

const ARTWORK_INTERVAL = 2_500;

/**
 * As miniaturas são geradas em segundo plano, depois do envio: busca de novo até aparecerem.
 * O limite evita consultar para sempre um acervo que nunca terá arte (falha permanente, por
 * exemplo). Ele conta a partir da última mudança no que falta, então uma temporada que chega
 * aos poucos ou um envio novo na mesma sessão ganham novas tentativas. Erros também contam.
 */
function pollMissingArtwork<T>(missing: (data: T) => string[], limit: number) {
  const seen = new WeakMap<object, { key: string; from: number }>();
  return (query: { state: { data?: T; dataUpdateCount: number; errorUpdateCount: number } }) => {
    const key = query.state.data ? missing(query.state.data).sort().join() : '';
    if (!key) {
      seen.delete(query);
      return false;
    }
    const updates = query.state.dataUpdateCount + query.state.errorUpdateCount;
    let entry = seen.get(query);
    if (entry?.key !== key) {
      entry = { key, from: updates };
      seen.set(query, entry);
    }
    return updates - entry.from < limit ? ARTWORK_INTERVAL : false;
  };
}

const homeArtworkInterval = pollMissingArtwork<HomeResponse>(
  (home) =>
    home.sections
      .flatMap((section) => section.items)
      .filter((item) => item.availability === 'AVAILABLE' && !item.posterUrl && !item.backdropUrl)
      .map((item) => item.id),
  8,
);

const detailArtworkInterval = pollMissingArtwork<MediaDetail>((media) => {
  const episodes = (media.series?.seasons ?? [])
    .flatMap((season) => season.episodes)
    .filter((episode) => episode.availability === 'AVAILABLE' && !episode.stillUrl)
    .map((episode) => episode.id);
  if (media.availability !== 'AVAILABLE') return episodes;
  return [...episodes, ...(media.posterUrl ? [] : ['poster']), ...(media.backdropUrl ? [] : ['backdrop'])];
}, 12);

export function useHome(enabled: boolean) {
  return useQuery({
    queryKey: ['home'],
    queryFn: ({ signal }) => apiFetch<HomeResponse>('/api/home', { signal }),
    enabled,
    // Reprodução e edições invalidam a chave; voltar ao início não precisa refazer tudo.
    staleTime: 30_000,
    refetchInterval: homeArtworkInterval,
  });
}

export function useSearch(params: SearchParams) {
  return useQuery({
    queryKey: ['search', params],
    queryFn: ({ signal }) => {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== '') search.set(key, String(value));
      }
      return apiFetch<Paged<MediaCardData>>(`/api/search?${search}`, { signal });
    },
    placeholderData: keepPreviousData,
  });
}

export function useMediaDetail(id: string | undefined) {
  return useQuery({
    queryKey: mediaKey(id ?? ''),
    queryFn: ({ signal }) => apiFetch<MediaDetail>(`/api/media/${encodeURIComponent(id!)}`, { signal }),
    enabled: Boolean(id),
    // Enquanto um fornecedor processa a obra, pergunta de novo; depois valem as regras das miniaturas.
    refetchInterval: (query) =>
      [query.state.data?.tmdb, query.state.data?.tvmaze, query.state.data?.engine].some((state) => state?.status === 'PENDING')
        ? 2_000
        : detailArtworkInterval(query),
  });
}

export function useEpisodeDetail(id: string | undefined) {
  return useQuery({
    queryKey: episodeKey(id ?? ''),
    queryFn: ({ signal }) => apiFetch<EpisodeDetail>(`/api/episodes/${encodeURIComponent(id!)}`, { signal }),
    enabled: Boolean(id),
  });
}

export type FlaggedList = 'favorites' | 'watchlist';

export function useFlagged(list: FlaggedList, page: number) {
  return useQuery({
    queryKey: ['me', list, page],
    queryFn: ({ signal }) => apiFetch<Paged<MediaCardData>>(`/api/me/${list}?page=${page}&limit=40`, { signal }),
    staleTime: 0,
  });
}

export function useHistory(page: number) {
  return useQuery({
    queryKey: ['me', 'history', page],
    queryFn: ({ signal }) => apiFetch<Paged<HistoryItem>>(`/api/me/history?page=${page}&limit=30`, { signal }),
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
}

export type Flag = 'favorite' | 'watchlist';

const FLAG_MESSAGES: Record<Flag, [string, string]> = {
  favorite: ['Adicionado aos favoritos', 'Removido dos favoritos'],
  watchlist: ['Adicionado à sua lista', 'Removido da sua lista'],
};

export function useSetFlag() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, flag, on }: { id: string; flag: Flag; on: boolean }) =>
      apiFetch<void>(`/api/media/${encodeURIComponent(id)}/${flag}`, { method: on ? 'PUT' : 'DELETE' }),
    onMutate: async ({ id, flag, on }) => {
      await client.cancelQueries({ queryKey: mediaKey(id) });
      const field = flag === 'favorite' ? 'isFavorite' : 'isInWatchlist';
      const previous = client.getQueryData<MediaDetail>(mediaKey(id));
      if (previous) client.setQueryData<MediaDetail>(mediaKey(id), { ...previous, [field]: on });
      const restoreCards = await updateCardsOptimistically(client, id, { [field]: on });
      return { previous, restoreCards };
    },
    onSuccess: (_data, { flag, on }) => toast.success(FLAG_MESSAGES[flag][on ? 0 : 1]),
    onError: (error, { id }, context) => {
      context?.restoreCards?.();
      if (context?.previous) client.setQueryData(mediaKey(id), context.previous);
      toast.error('Não foi possível atualizar', getErrorMessage(error));
    },
    // Só o que muda de conteúdo é buscado agora; as demais grades já foram ajustadas e
    // ficam apenas marcadas para a próxima visita.
    onSettled: (_data, _error, { id, flag }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['me', flag === 'favorite' ? 'favorites' : 'watchlist'] }),
        client.invalidateQueries({ queryKey: mediaKey(id) }),
        ...['home', 'search', 'libraries'].map((key) => client.invalidateQueries({ queryKey: [key], refetchType: 'none' })),
      ]),
  });
}
