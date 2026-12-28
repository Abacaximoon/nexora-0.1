import { useCan } from '@/features/auth/session';
import { useLibraryDrop, useMediaDragging } from '@/features/libraries/dnd';
import { sortLibraries } from '@/features/libraries/logic';
import { libraryIcon } from '@/features/libraries/meta';
import { useLibraryOrder } from '@/features/libraries/order';
import { useLibraries } from '@/features/libraries/queries';
import type { Library } from '@/lib/types';
import { cn } from '@/lib/utils';

function Target({ library }: { library: Library }) {
  const drop = useLibraryDrop(library);
  const Icon = libraryIcon(library);
  return (
    <li
      data-upload-library-id={library.id}
      data-dock-target
      {...drop.handlers}
      className={cn(
        'flex min-h-14 items-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface px-4 text-sm font-medium',
        drop.over && 'border-accent! bg-surface-2 ring-2 ring-accent',
      )}
    >
      <Icon aria-hidden className="size-5" />
      {library.name}
    </li>
  );
}

/** Destinos flutuantes enquanto um card é arrastado: não exige sair da página nem rolar. */
export function MediaDropDock() {
  const dragging = useMediaDragging();
  const can = useCan();
  const libraries = useLibraries();
  const [order] = useLibraryOrder();
  if (!dragging || !can('library.manage') || !libraries.data?.length) return null;
  return (
    <div
      role="region"
      aria-label="Soltar para mover"
      className="fixed inset-x-2 bottom-20 z-50 mx-auto max-h-[40dvh] max-w-4xl overflow-y-auto rounded-xl border border-line-strong bg-bg-soft p-3 shadow-overlay md:bottom-4"
    >
      <p className="mb-2 text-sm text-muted">Solte numa biblioteca para mover</p>
      <ul className="flex flex-wrap gap-2">
        {sortLibraries(libraries.data, order).map((library) => (
          <Target key={library.id} library={library} />
        ))}
      </ul>
    </div>
  );
}
