import type { DragEvent, ReactNode } from 'react';
import { useCan } from '@/features/auth/session';
import { startMediaDrag } from '@/features/libraries/dnd';
import type { MediaCardData } from '@/lib/types';

/** Episódios acompanham a série: só obras mudam de biblioteca. */
export const isManageable = (item: MediaCardData) => item.type !== 'EPISODE';
export const mediaItemIdOf = (item: MediaCardData) => item.mediaItemId ?? item.id;

/** Torna o card arrastável até uma biblioteca; `group` devolve a seleção que vai junto. */
export function DraggableMedia({
  item,
  group,
  children,
}: {
  item: MediaCardData;
  group?: () => MediaCardData[];
  children: ReactNode;
}) {
  const enabled = useCan()('library.manage') && isManageable(item);
  const onDragStart = (event: DragEvent) =>
    startMediaDrag(
      event,
      (group?.() ?? [item]).map((entry) => ({ id: mediaItemIdOf(entry), libraryId: entry.libraryId })),
    );
  return (
    <div
      data-testid={`media-${mediaItemIdOf(item)}`}
      draggable={enabled || undefined}
      onDragStart={enabled ? onDragStart : undefined}
    >
      {children}
    </div>
  );
}
