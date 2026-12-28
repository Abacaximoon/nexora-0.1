import { useState, useSyncExternalStore, type DragEvent } from 'react';
import { useToast } from '@/components/ui/toast';
import { useCan } from '@/features/auth/session';
import type { Library } from '@/lib/types';
import { useMoveMedia } from './mutations';

// Tipos próprios: nunca se confundem com arquivos do computador (tratados pelo envio).
export const MEDIA_DRAG = 'application/x-nexora-media';
export const LIBRARY_DRAG = 'application/x-nexora-library';

export interface DraggedMedia {
  id: string;
  libraryId: string;
}

let dragging = false;
const listeners = new Set<() => void>();
function setDragging(value: boolean) {
  dragging = value;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useMediaDragging() {
  return useSyncExternalStore(subscribe, () => dragging);
}

export function startMediaDrag(event: DragEvent, items: DraggedMedia[]) {
  event.dataTransfer.setData(MEDIA_DRAG, JSON.stringify(items));
  event.dataTransfer.effectAllowed = 'move';
  // Mudar o DOM dentro do dragstart cancela o arraste em alguns navegadores.
  const show = window.setTimeout(() => setDragging(true));
  const end = () => {
    window.removeEventListener('dragend', end);
    window.removeEventListener('drop', end);
    window.clearTimeout(show);
    setDragging(false);
  };
  window.addEventListener('dragend', end);
  window.addEventListener('drop', end);
}

function readMedia(event: DragEvent): DraggedMedia[] {
  try {
    return JSON.parse(event.dataTransfer.getData(MEDIA_DRAG)) as DraggedMedia[];
  } catch {
    return [];
  }
}

/** Destino para cards de mídia e, se `onReorder` for dado, para reordenar bibliotecas. */
export function useLibraryDrop(library: Library, onReorder?: (draggedId: string) => void) {
  const can = useCan();
  const toast = useToast();
  const move = useMoveMedia();
  const [over, setOver] = useState(false);
  const canMove = can('library.manage');

  const accepts = (event: DragEvent) => {
    const types = Array.from(event.dataTransfer.types);
    return (canMove && types.includes(MEDIA_DRAG)) || (Boolean(onReorder) && types.includes(LIBRARY_DRAG));
  };
  const allow = (event: DragEvent) => {
    if (!accepts(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setOver(true);
  };

  return {
    over,
    handlers: {
      onDragEnter: allow,
      onDragOver: allow,
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        setOver(false);
        if (!accepts(event)) return;
        event.preventDefault();
        const dragged = event.dataTransfer.getData(LIBRARY_DRAG);
        if (dragged) return onReorder?.(dragged);
        const ids = readMedia(event)
          .filter((item) => item.libraryId !== library.id)
          .map((item) => item.id);
        if (ids.length) move.mutate({ ids, library });
        else toast.success(`Já está em “${library.name}”`);
      },
    },
  };
}
