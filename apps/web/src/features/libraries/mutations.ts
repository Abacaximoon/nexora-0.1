import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/toast';
import { sessionKey } from '@/features/auth/session';
import { invalidateCatalog } from '@/features/media/queries';
import { apiFetch } from '@/lib/api';
import type { Library, SessionUser } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { librariesKey } from './queries';

const count = (total: number) => `${total} ${total === 1 ? 'item' : 'itens'}`;

export function useMoveMedia() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ ids, library }: { ids: string[]; library: Library }) =>
      apiFetch<void>('/api/libraries/move', { method: 'POST', body: { mediaItemIds: ids, libraryId: library.id } }),
    onSuccess: async (_data, { ids, library }) => {
      toast.success(`${count(ids.length)} em “${library.name}”`, 'Os arquivos no disco não mudam de lugar.');
      await invalidateCatalog(client);
    },
    onError: (error) => toast.error('Não foi possível mover', getErrorMessage(error)),
  });
}

export function useBatchEdit() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: { mediaItemIds: string[]; year?: number | null; contentRating?: string | null; overview?: string | null }) =>
      apiFetch<void>('/api/libraries/batch', { method: 'PATCH', body }),
    onSuccess: async (_data, { mediaItemIds }) => {
      toast.success(`${count(mediaItemIds.length)} atualizado(s)`);
      await invalidateCatalog(client);
    },
  });
}

export function useDeleteLibrary() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, transferTo }: { id: string; transferTo?: string }) =>
      apiFetch<void>(`/api/libraries/${encodeURIComponent(id)}${transferTo ? `?transferTo=${encodeURIComponent(transferTo)}` : ''}`, {
        method: 'DELETE',
      }),
    onSuccess: async (_data, { id }) => {
      client.removeQueries({ queryKey: [...librariesKey, id] });
      client.setQueryData<Library[]>(librariesKey, (list) => list?.filter((library) => library.id !== id));
      client.setQueryData<SessionUser | null>(sessionKey, (user) =>
        user && user.preferences.defaultLibraryId === id
          ? { ...user, preferences: { ...user.preferences, defaultLibraryId: null } }
          : user,
      );
      toast.success('Biblioteca excluída');
      await Promise.all([invalidateCatalog(client), client.invalidateQueries({ queryKey: sessionKey })]);
    },
    // A contagem pode ter mudado (ex.: 409): atualiza para oferecer a transferência.
    onError: () => client.invalidateQueries({ queryKey: librariesKey }),
  });
}
