import { FolderInput, Info, MoreHorizontal, Pencil, ScanSearch, SquareCheck } from 'lucide-react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, IconButton } from '@/components/ui/button';
import { DropdownItem, DropdownMenu } from '@/components/ui/dropdown';
import { useCan } from '@/features/auth/session';
import { EngineIdentifyDialog } from '@/features/metadata/engine/EngineIdentifyDialog';
import { rangeSelection } from '@/features/libraries/logic';
import { MediaCard } from '@/features/libraries/MediaCard';
import type { MediaCardData } from '@/lib/types';
import { cn } from '@/lib/utils';
import { BatchEditDialog, MoveDialog } from './BulkDialogs';
import { DraggableMedia, isManageable } from './DraggableMedia';
import { detailLink } from './logic';

const GRID =
  'grid gap-x-4 gap-y-6 grid-cols-[repeat(auto-fill,minmax(min(9rem,42%),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]';

const WIDE_GRID = 'grid gap-x-4 gap-y-6 grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))]';

export function MediaGrid({
  items,
  footer,
  stale,
  wide = false,
  aspect,
}: {
  items: MediaCardData[];
  footer?: (item: MediaCardData) => ReactNode;
  stale?: boolean;
  wide?: boolean;
  aspect?: string;
}) {
  const can = useCan();
  const navigate = useNavigate();
  const canMove = can('library.manage');
  const canEdit = can('media.edit_metadata');
  const manage = canMove || canEdit;

  const [picked, setPicked] = useState<string[]>([]);
  const [anchor, setAnchor] = useState('');
  const [menuId, setMenuId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'move' | 'edit'; items: MediaCardData[] } | null>(null);

  const [identifying, setIdentifying] = useState<string | null>(null);

  const ids = items.filter(isManageable).map((item) => item.id);
  // Só vale o que ainda está na tela (troca de página, filtro ou movimentação).
  const selected = items.filter((item) => picked.includes(item.id));

  const toggle = (id: string, range: boolean) => {
    if (range && anchor) setPicked((current) => [...new Set([...current, ...rangeSelection(ids, anchor, id)])]);
    else setPicked((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
    setAnchor(id);
  };

  /** Ação sobre um card selecionado vale para a seleção inteira. */
  const groupOf = (item: MediaCardData) => (picked.includes(item.id) ? selected : [item]);

  const onKeyDown = (event: KeyboardEvent) => {
    // Teclas digitadas no diálogo (portal) sobem pela árvore do React até a grade.
    if (!manage || dialog || identifying) return;
    if (event.key === 'Escape') setPicked([]);
    if (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      setPicked(ids);
    }
  };

  const close = () => setDialog(null);
  const done = () => {
    setDialog(null);
    setPicked([]);
  };

  return (
    <div onKeyDown={onKeyDown}>
      {manage && selected.length > 0 && (
        <div role="toolbar" aria-label="Ações da seleção" className="panel sticky top-16 z-20 mb-4 flex flex-wrap items-center gap-2 p-3">
          <p role="status" className="mr-auto text-sm font-semibold">
            {selected.length} {selected.length === 1 ? 'selecionado' : 'selecionados'}
          </p>
          <Button size="sm" onClick={() => setPicked(ids)}>
            Selecionar página
          </Button>
          {canMove && (
            <Button size="sm" onClick={() => setDialog({ kind: 'move', items: selected })} icon={<FolderInput aria-hidden className="size-4" />}>
              Mover
            </Button>
          )}
          {canEdit && (
            <Button size="sm" onClick={() => setDialog({ kind: 'edit', items: selected })} icon={<Pencil aria-hidden className="size-4" />}>
              Editar em lote
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
            Limpar
          </Button>
          <p className="hidden w-full text-xs text-muted md:block">
            Shift+clique seleciona um intervalo. Com o foco na grade: Ctrl+A seleciona a página, Esc limpa.
          </p>
        </div>
      )}

      <ul className={cn(wide ? WIDE_GRID : GRID, stale && 'opacity-60')} aria-busy={stale}>
        {items.map((item) => {
          const manageable = manage && isManageable(item);
          const checked = picked.includes(item.id);
          return (
            <li
              key={item.id}
              className={cn('min-w-0 rounded-lg', checked && 'ring-2 ring-accent ring-offset-2 ring-offset-bg')}
              onContextMenu={(event) => {
                if (!manageable) return;
                event.preventDefault();
                setMenuId(item.id);
              }}
            >
              <DraggableMedia item={item} group={() => groupOf(item)}>
                <MediaCard item={item} wide={wide} aspect={aspect} to={detailLink(item)} footer={footer?.(item)} />
              </DraggableMedia>
              {manageable && (
                <div className="mt-1 flex items-center justify-between gap-1">
                  <label className="flex size-11 cursor-pointer items-center justify-center md:size-9">
                    <input
                      type="checkbox"
                      className="size-5 accent-[var(--accent)]"
                      aria-label={`Selecionar ${item.title}`}
                      checked={checked}
                      onChange={(event) => toggle(item.id, (event.nativeEvent as MouseEvent).shiftKey)}
                    />
                  </label>
                  <DropdownMenu
                    open={menuId === item.id}
                    onOpenChange={(open) => setMenuId(open ? item.id : null)}
                    trigger={
                      <IconButton label={`Ações de ${item.title}`} tooltip={false}>
                        <MoreHorizontal aria-hidden className="size-5" />
                      </IconButton>
                    }
                  >
                    <DropdownItem onSelect={() => toggle(item.id, false)}>
                      <SquareCheck aria-hidden className="size-4" /> {checked ? 'Desmarcar' : 'Selecionar'}
                    </DropdownItem>
                    {canMove && (
                      <DropdownItem onSelect={() => setDialog({ kind: 'move', items: groupOf(item) })}>
                        <FolderInput aria-hidden className="size-4" /> Mover para…
                      </DropdownItem>
                    )}
                    {canEdit && (
                      <DropdownItem onSelect={() => setDialog({ kind: 'edit', items: groupOf(item) })}>
                        <Pencil aria-hidden className="size-4" /> Editar…
                      </DropdownItem>
                    )}
                    {canEdit && (
                      <DropdownItem onSelect={() => setIdentifying(item.id)}>
                        <ScanSearch aria-hidden className="size-4" /> Corrigir identificação
                      </DropdownItem>
                    )}
                    <DropdownItem onSelect={() => navigate(detailLink(item))}>
                      <Info aria-hidden className="size-4" /> Abrir detalhes
                    </DropdownItem>
                  </DropdownMenu>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {identifying && <EngineIdentifyDialog mediaId={identifying} onClose={() => setIdentifying(null)} />}
      {dialog?.kind === 'move' && <MoveDialog items={dialog.items} onClose={close} onDone={done} />}
      {dialog?.kind === 'edit' && <BatchEditDialog items={dialog.items} onClose={close} onDone={done} />}
    </div>
  );
}

export function MediaGridSkeleton({ wide = false, aspect = '2 / 3' }: { wide?: boolean; aspect?: string }) {
  return (
    <div role="status" className={wide ? WIDE_GRID : GRID}>
      <span className="sr-only">Carregando</span>
      {Array.from({ length: 10 }, (_, index) => (
        <div key={index} className="skeleton" style={{ aspectRatio: aspect }} />
      ))}
    </div>
  );
}
