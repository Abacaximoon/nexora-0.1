import { keepPreviousData, useQuery, type QueryClient } from '@tanstack/react-query';
import { adminKeys } from '@/features/admin/queries';
import { invalidateCatalog } from '@/features/media/queries';
import { apiFetch } from '@/lib/api';
import type { Paged } from '@/lib/types';
import type { InboxItem } from './logic';

export function useInboxList(params: { page: number; status: string; libraryId: string }) {
  return useQuery({
    queryKey: ['inbox', 'list', params],
    queryFn: ({ signal }) => {
      const search = new URLSearchParams({ page: String(params.page), limit: '30' });
      if (params.status) search.set('status', params.status);
      if (params.libraryId) search.set('libraryId', params.libraryId);
      return apiFetch<Paged<InboxItem>>(`/api/inbox?${search}`, { signal });
    },
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export function useInboxItem(id: string | null) {
  return useQuery({
    queryKey: ['inbox', 'item', id],
    queryFn: ({ signal }) => apiFetch<InboxItem>(`/api/inbox/${encodeURIComponent(id!)}`, { signal }),
    enabled: Boolean(id),
    staleTime: 0,
  });
}

/** Depois de importar ou ignorar. */
export function invalidateInbox(client: QueryClient) {
  return Promise.all([
    invalidateCatalog(client),
    client.invalidateQueries({ queryKey: ['inbox'] }),
    client.invalidateQueries({ queryKey: adminKeys.overview }),
    client.invalidateQueries({ queryKey: ['admin', 'jobs'] }),
  ]);
}
