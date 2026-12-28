import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCan } from '@/features/auth/session';
import { apiFetch, unwrapItem, unwrapList } from '@/lib/api';
import type { Library, MediaCardData, Paged } from '@/lib/types';

export const librariesKey = ['libraries'] as const;

export function useLibraries() {
  const can = useCan();
  return useQuery({
    queryKey: librariesKey,
    queryFn: async ({ signal }) =>
      unwrapList<Library>(await apiFetch<unknown>('/api/libraries', { signal }), 'libraries'),
    enabled: can('library.view') || can('library.manage'),
  });
}

export function useLibrary(id: string) {
  return useQuery({
    queryKey: [...librariesKey, id],
    queryFn: async ({ signal }) =>
      unwrapItem<Library>(
        await apiFetch<unknown>(`/api/libraries/${encodeURIComponent(id)}`, { signal }),
        'library',
      ),
  });
}

export type ItemSort = 'recent' | 'title' | '-year';

export function useLibraryItems(id: string, params: { page: number; q: string; sort: ItemSort }) {
  return useQuery({
    queryKey: [...librariesKey, id, 'items', params],
    queryFn: ({ signal }) => {
      const search = new URLSearchParams({ page: String(params.page), limit: '40', sort: params.sort });
      if (params.q) search.set('q', params.q);
      return apiFetch<Paged<MediaCardData>>(`/api/libraries/${encodeURIComponent(id)}/items?${search}`, { signal });
    },
    // Só reaproveita a página anterior dentro da mesma biblioteca.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === id ? keepPreviousData(previous) : undefined,
  });
}
