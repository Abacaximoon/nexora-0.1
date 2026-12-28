import { MoreVertical } from 'lucide-react';
import { type DragEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IconButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/display';
import { DropdownMenu } from '@/components/ui/dropdown';
import { hueFrom } from '@/features/beta/logic';
import type { Library } from '@/lib/types';
import { cn } from '@/lib/utils';
import { LIBRARY_DRAG, useLibraryDrop } from './dnd';
import { libraryIcon, libraryTypeLabel } from './meta';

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
  const hue = library.isSystem ? 38 : hueFrom(library.name);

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
        'group panel relative flex min-h-44 min-w-0 flex-col overflow-hidden transition-[border-color,transform] hover:-translate-y-0.5 hover:border-line-strong motion-reduce:hover:translate-y-0',
        library.isSystem && 'border-dashed',
        drop.over && 'border-accent! ring-2 ring-accent',
      )}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-80"
        style={{ background: `radial-gradient(110% 90% at 100% 0%, hsl(${hue} 75% 52% / 0.34), transparent 70%)` }}
      />
      <Icon aria-hidden className="pointer-events-none absolute -right-4 -bottom-5 size-32 opacity-[0.07]" />
      <Link to={`/libraries/${library.id}`} draggable={false} className="relative flex flex-1 flex-col justify-between gap-5 rounded-lg p-5">
        <span
          className="flex size-12 items-center justify-center rounded-lg border border-line-strong/60"
          style={{ background: `hsl(${hue} 70% 45% / 0.28)` }}
        >
          <Icon aria-hidden className="size-6" />
        </span>
        <span className="block min-w-0">
          <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            {library.isSystem ? <Badge tone="warning">Sistema</Badge> : libraryTypeLabel(library.type)}
            {isDefault && <Badge tone="info">Padrão</Badge>}
          </span>
          <span className="mt-1 block font-display text-xl font-bold break-words">{library.name}</span>
          {library.description && <span className="mt-1 line-clamp-2 text-sm text-muted">{library.description}</span>}
          <span className="mt-2 block text-sm font-semibold tabular-nums">
            {library.itemCount.toLocaleString('pt-BR')} {library.itemCount === 1 ? 'item' : 'itens'}
          </span>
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
