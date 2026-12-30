import { MoreVertical } from 'lucide-react';
import { type DragEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IconButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/display';
import { DropdownMenu } from '@/components/ui/dropdown';
import type { Library } from '@/lib/types';
import { cn } from '@/lib/utils';
import { LIBRARY_DRAG, useLibraryDrop } from './dnd';
import { libraryIcon } from './meta';

export function LibraryCard({
  library,
  isDefault = false,
  menu,
  onReorder,
}: {
  library: Library;
  isDefault?: boolean;
  /** Itens do menu de ações (também abre com o botão direito). */
  menu?: { open: boolean; setOpen: (open: boolean) => void; items: ReactNode };
  onReorder?: (draggedId: string) => void;
}) {
  const Icon = libraryIcon(library);
  const drop = useLibraryDrop(library, onReorder);

  const onDragStart = (event: DragEvent) => {
    event.dataTransfer.setData(LIBRARY_DRAG, library.id);
    event.dataTransfer.effectAllowed = 'move';
  };

  return (
    <article
      data-upload-library-id={library.id}
      data-system={library.isSystem || undefined}
      draggable={Boolean(onReorder)}
      onDragStart={onReorder ? onDragStart : undefined}
      onContextMenu={(event) => {
        if (!menu) return;
        event.preventDefault();
        menu.setOpen(true);
      }}
      {...drop.handlers}
      className={cn(
        'panel group relative flex min-w-0 flex-col hover:border-line-strong',
        library.isSystem && 'border-dashed',
        drop.over && 'border-accent! ring-2 ring-accent',
      )}
    >
      <Link to={`/libraries/${library.id}`} draggable={false} className="flex flex-1 items-start gap-3 rounded-lg p-4 pr-14">
        <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" />
        <span className="block min-w-0">
          <span className="block font-semibold break-words">{library.name}</span>
          <span className="mt-0.5 block text-sm text-muted tabular-nums">
            {library.itemCount.toLocaleString('pt-BR')} {library.itemCount === 1 ? 'item' : 'itens'}
          </span>
          {library.description && <span className="mt-1.5 line-clamp-2 text-sm text-muted">{library.description}</span>}
          {(library.isSystem || isDefault) && (
            <span className="mt-2 flex flex-wrap gap-1.5">
              {library.isSystem && <Badge>Sistema</Badge>}
              {isDefault && <Badge tone="info">Padrão</Badge>}
            </span>
          )}
        </span>
      </Link>
      {menu && (
        <div className="absolute top-2 right-2">
          <DropdownMenu
            open={menu.open}
            onOpenChange={menu.setOpen}
            trigger={
              <IconButton label={`Ações de ${library.name}`} tooltip={false}>
                <MoreVertical aria-hidden className="size-5" />
              </IconButton>
            }
          >
            {menu.items}
          </DropdownMenu>
        </div>
      )}
    </article>
  );
}
