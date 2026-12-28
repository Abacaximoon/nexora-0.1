import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LibraryBig, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, IconButton, buttonClass } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Badge, SkeletonList } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { LibraryFormDialog } from '@/features/admin/LibraryForm';
import { ScanButton } from '@/features/admin/ScanButton';
import { useCan } from '@/features/auth/session';
import { libraryIcon, libraryTypeLabel } from '@/features/libraries/meta';
import { librariesKey, useLibraries } from '@/features/libraries/queries';
import { apiFetch } from '@/lib/api';
import { useDocumentTitle } from '@/lib/hooks';
import type { Library } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

export default function LibrariesPage() {
  useDocumentTitle('Gerenciar bibliotecas');
  const libraries = useLibraries();
  const can = useCan();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Library | 'new' | null>(null);
  const [removing, setRemoving] = useState<Library | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/api/libraries/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: librariesKey });
      setRemoving(null);
      toast.success('Biblioteca excluída');
    },
    onError: (error) => toast.error('Não foi possível excluir', getErrorMessage(error)),
  });

  const createButton = (
    <Button variant="primary" onClick={() => setEditing('new')} icon={<Plus aria-hidden className="size-4" />}>
      Nova biblioteca
    </Button>
  );

  return (
    <>
      <PageHeader title="Gerenciar bibliotecas" actions={createButton} />
      {libraries.isPending ? (
        <SkeletonList />
      ) : libraries.isError ? (
        <ErrorState error={libraries.error} onRetry={() => void libraries.refetch()} />
      ) : libraries.data.length === 0 ? (
        <EmptyState icon={<LibraryBig className="size-9" />} title="Nenhuma biblioteca" description="Crie uma biblioteca apontando para um local de armazenamento." action={createButton} />
      ) : (
        <ul className="ui-rows panel divide-y divide-line">
          {libraries.data.map((library) => {
            const Icon = libraryIcon(library);
            return (
              <li key={library.id} className="flex flex-wrap items-center gap-3 p-4">
                <Icon aria-hidden className="size-5 text-muted" />
                <div className="min-w-0 flex-1 basis-48">
                  <h2 className="font-sans text-sm font-semibold tracking-normal break-words">{library.name}</h2>
                  <p className="text-xs text-muted">
                    {libraryTypeLabel(library.type)} · {library.itemCount} {library.itemCount === 1 ? 'item' : 'itens'} · {library.folderCount}{' '}
                    {library.folderCount === 1 ? 'diretório' : 'diretórios'}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {library.watchEnabled && <Badge tone="info">Monitorada</Badge>}
                    {library.autoOrganize && <Badge>Organização automática</Badge>}
                    {library.folders.some((folder) => folder.status === 'MISSING' || folder.status === 'UNAVAILABLE') && (
                      <Badge tone="danger">Diretório indisponível</Badge>
                    )}
                  </div>
                  <div className="mt-2">
                    <ScanButton library={library} />
                  </div>
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-1">
                  {can('library.view') && (
                    <Link to={`/libraries/${library.id}`} className={buttonClass('ghost', 'sm')}>
                      Ver biblioteca
                    </Link>
                  )}
                  <IconButton label={`Editar ${library.name}`} onClick={() => setEditing(library)}>
                    <Pencil aria-hidden className="size-4" />
                  </IconButton>
                  <IconButton label={`Excluir ${library.name}`} onClick={() => setRemoving(library)}>
                    <Trash2 aria-hidden className="size-4" />
                  </IconButton>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing && <LibraryFormDialog library={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Excluir biblioteca?"
        description={`A biblioteca “${removing?.name ?? ''}” será removida do Nexora. Os arquivos no disco não são apagados. Bibliotecas com itens não podem ser excluídas.`}
        confirmLabel="Excluir biblioteca"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </>
  );
}
