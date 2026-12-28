import type { ReactNode } from 'react';
import { MediaCard } from '@/features/libraries/MediaCard';
import type { MediaCardData } from '@/lib/types';
import { cn } from '@/lib/utils';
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
  return (
    <ul className={cn(wide ? WIDE_GRID : GRID, stale && 'opacity-60')} aria-busy={stale}>
      {items.map((item) => (
        <li key={item.id} className="min-w-0">
          <MediaCard item={item} wide={wide} aspect={aspect} to={detailLink(item)} footer={footer?.(item)} />
        </li>
      ))}
    </ul>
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
