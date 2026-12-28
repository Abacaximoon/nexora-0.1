import { ArrowDown, ArrowUp, LibraryBig, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, IconButton, buttonClass } from '@/components/ui/button';
import { Badge, SkeletonList } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { LibraryFormDialog } from '@/features/admin/LibraryForm';
import { ScanButton } from '@/features/admin/ScanButton';
import { useCan } from '@/features/auth/session';
import { libraryIcon, libraryTypeLabel } from '@/features/libraries/meta';
import { DeleteLibraryDialog } from '@/features/libraries/DeleteLibraryDialog';
import { moveId, sortLibraries } from '@/features/libraries/logic';
import { useLibraryOrder } from '@/features/libraries/order';
import { useLibraries } from '@/features/libraries/queries';
import { useDocumentTitle } from '@/lib/hooks';
import type { Library } from '@/lib/types';

export default function LibrariesPage() {
  useDocumentTitle('Gerenciar bibliotecas');
  const libraries = useLibraries();
  const can = useCan();
  const [order, setOrder] = useLibraryOrder();
  const [editing, setEditing] = useState<Library | 'new' | null>(null);
  const [removing, setRemoving] = useState<Library | null>(null);

  const sorted = sortLibraries(libraries.data ?? [], order);
  const ids = sorted.map((library) => library.id);

  const createButton = (
    <Button variant="primary" onClick={() => setEditing('new')} icon={<Plus aria-hidden className="size-4" />}>
      Nova biblioteca
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Gerenciar bibliotecas"
        description="A ordem definida aqui é salva somente neste navegador."
        actions={createButton}
      />
      {libraries.isPending ? (
        <SkeletonList />
      ) : libraries.isError ? (
        <ErrorState error={libraries.error} onRetry={() => void libraries.refetch()} />
      ) : libraries.data.length === 0 ? (
        <EmptyState icon={<LibraryBig className="size-9" />} title="Nenhuma biblioteca" description="Crie uma biblioteca apontando para um local de armazenamento." action={createButton} />
      ) : (
        <ul className="ui-rows panel divide-y divide-line">
          {sorted.map((library, index) => {
            const Icon = libraryIcon(library);
            return (
              <li key={library.id} data-upload-library-id={library.id} className="flex flex-wrap items-center gap-3 p-4">
                <Icon aria-hidden className="size-5 text-muted" />
                <div className="min-w-0 flex-1 basis-48">
                  <h2 className="font-sans text-sm font-semibold tracking-normal break-words">{library.name}</h2>
                  <p className="text-xs text-muted">
                    {libraryTypeLabel(library.type)} · {library.itemCount} {library.itemCount === 1 ? 'item' : 'itens'} · {library.folderCount}{' '}
                    {library.folderCount === 1 ? 'diretório' : 'diretórios'}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {library.isSystem && <Badge tone="warning">Sistema · não pode ser editada nem removida</Badge>}
                    {library.watchEnabled && <Badge tone="info">Monitorada</Badge>}
                    {library.autoOrganize && <Badge>Organização automática</Badge>}
                    {library.folders.some((folder) => folder.status === 'MISSING' || folder.status === 'UNAVAILABLE') && (
                      <Badge tone="danger">Diretório indisponível</Badge>
                    )}
                  </div>
                  {library.folders.length > 0 && (
                    <div className="mt-2">
                      <ScanButton library={library} />
                    </div>
                  )}
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-1">
                  {can('library.view') && (
                    <Link to={`/libraries/${library.id}`} className={buttonClass('ghost', 'sm')}>
                      Ver biblioteca
                    </Link>
                  )}
                  <IconButton label={`Mover ${library.name} para cima`} disabled={index === 0} onClick={() => setOrder(moveId(ids, library.id, -1))}>
                    <ArrowUp aria-hidden className="size-4" />
                  </IconButton>
                  <IconButton
                    label={`Mover ${library.name} para baixo`}
                    disabled={index === sorted.length - 1}
                    onClick={() => setOrder(moveId(ids, library.id, 1))}
                  >
                    <ArrowDown aria-hidden className="size-4" />
                  </IconButton>
                  <IconButton label={`Editar ${library.name}`} disabled={library.isSystem} onClick={() => setEditing(library)}>
                    <Pencil aria-hidden className="size-4" />
                  </IconButton>
                  <IconButton label={`Excluir ${library.name}`} disabled={library.isSystem} onClick={() => setRemoving(library)}>
                    <Trash2 aria-hidden className="size-4" />
                  </IconButton>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing && <LibraryFormDialog library={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {removing && <DeleteLibraryDialog library={removing} onClose={() => setRemoving(null)} />}
    </>
  );
}
