import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { DropdownItem, DropdownLabel, DropdownSeparator } from '@/components/ui/dropdown';
import { useCan, useSession } from '@/features/auth/session';
import type { Library } from '@/lib/types';
import { DeleteLibraryDialog } from './DeleteLibraryDialog';
import { LibraryCard } from './LibraryCard';
import { placeBefore, resolveDefaultLibrary, sortLibraries } from './logic';
import { useLibraryOrder } from './order';

const LibraryFormDialog = lazy(() =>
  import('@/features/admin/LibraryForm').then((module) => ({ default: module.LibraryFormDialog })),
);

const DISABLED = 'data-[disabled]:cursor-default data-[disabled]:opacity-40';

/** `libraries` é a lista completa; `visible` filtra o que aparece sem perder a ordem das ocultas. */
export function LibraryGrid({ libraries, visible }: { libraries: Library[]; visible?: (library: Library) => boolean }) {
  const can = useCan();
  const defaultId = useSession().data?.preferences?.defaultLibraryId;
  const [order, setOrder] = useLibraryOrder();
  const [menuId, setMenuId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Library | null>(null);
  const [removing, setRemoving] = useState<Library | null>(null);

  const sorted = sortLibraries(libraries, order);
  const shown = visible ? sorted.filter(visible) : sorted;
  const ids = sorted.map((library) => library.id);
  const defaultLibrary = resolveDefaultLibrary(libraries, defaultId);
  const canManage = can('library.manage');

  /** Troca com a vizinha visível. */
  const step = (index: number, delta: -1 | 1) => {
    const neighbor = shown[index + delta];
    if (neighbor) setOrder(placeBefore(ids, shown[index]!.id, neighbor.id));
  };

  if (!shown.length) return null;

  return (
    <>
      <ul className="ui-library-grid grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((library, index) => (
          <li key={library.id} className="grid min-w-0">
            <LibraryCard
              library={library}
              isDefault={library.id === defaultLibrary?.id}
              onReorder={(dragged) => setOrder(placeBefore(ids, dragged, library.id))}
              menu={{
                open: menuId === library.id,
                setOpen: (open) => setMenuId(open ? library.id : null),
                items: (
                  <>
                    <DropdownItem className={DISABLED} disabled={index === 0} onSelect={() => step(index, -1)}>
                      <ArrowUp aria-hidden className="size-4" /> Mover para antes
                    </DropdownItem>
                    <DropdownItem className={DISABLED} disabled={index === shown.length - 1} onSelect={() => step(index, 1)}>
                      <ArrowDown aria-hidden className="size-4" /> Mover para depois
                    </DropdownItem>
                    <DropdownLabel>
                      <span className="block max-w-56 text-xs text-muted">A ordem é salva somente neste navegador.</span>
                    </DropdownLabel>
                    {canManage && (
                      <>
                        <DropdownSeparator />
                        <DropdownItem className={DISABLED} disabled={library.isSystem} onSelect={() => setEditing(library)}>
                          <Pencil aria-hidden className="size-4" /> Editar
                        </DropdownItem>
                        <DropdownItem className={DISABLED} disabled={library.isSystem} onSelect={() => setRemoving(library)}>
                          <Trash2 aria-hidden className="size-4" /> Excluir
                        </DropdownItem>
                        {library.isSystem && (
                          <DropdownLabel>
                            <span className="block max-w-56 text-xs text-muted">
                              A biblioteca do sistema não pode ser editada nem removida.
                            </span>
                          </DropdownLabel>
                        )}
                      </>
                    )}
                  </>
                ),
              }}
            />
          </li>
        ))}
      </ul>
      {editing && (
        <Suspense fallback={null}>
          <LibraryFormDialog library={editing} onClose={() => setEditing(null)} />
        </Suspense>
      )}
      {removing && <DeleteLibraryDialog library={removing} onClose={() => setRemoving(null)} />}
    </>
  );
}
