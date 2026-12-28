import type { ReactNode } from 'react';
import { MediaCard } from '@/features/libraries/MediaCard';
import type { MediaCardData } from '@/lib/types';
import { cn } from '@/lib/utils';
import { detailLink } from './logic';

const GRID =
  'grid gap-x-4 gap-y-6 grid-cols-[repeat(auto-fill,minmax(min(9rem,42%),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]';

export function MediaGrid({
  items,
  footer,
  stale,
}: {
  items: MediaCardData[];
  footer?: (item: MediaCardData) => ReactNode;
  stale?: boolean;
}) {
  return (
    <ul className={cn(GRID, stale && 'opacity-60')} aria-busy={stale}>
      {items.map((item) => (
        <li key={item.id} className="min-w-0">
          <MediaCard item={item} to={detailLink(item)} footer={footer?.(item)} />
        </li>
      ))}
    </ul>
  );
}

export function MediaGridSkeleton() {
  return (
    <div role="status" className={GRID}>
      <span className="sr-only">Carregando</span>
      {Array.from({ length: 10 }, (_, index) => (
        <div key={index} className="skeleton aspect-2/3" />
      ))}
    </div>
  );
}
