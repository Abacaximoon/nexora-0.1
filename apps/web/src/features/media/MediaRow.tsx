import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { IconButton } from '@/components/ui/button';
import { MediaCard } from '@/features/libraries/MediaCard';
import { useCan } from '@/features/auth/session';
import type { HomeSection } from '@/lib/types';
import { DraggableMedia } from './DraggableMedia';
import { detailLink, watchLink } from './logic';

export function MediaRow({ section }: { section: HomeSection }) {
  const can = useCan();
  const titleId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ overflow: false, start: true, end: true });
  const continuing = section.layout === 'CONTINUE';
  const wide = continuing || section.layout === 'BACKDROP';

  const measure = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const overflow = list.scrollWidth - list.clientWidth > 4;
    const start = list.scrollLeft <= 4;
    const end = list.scrollLeft + list.clientWidth >= list.scrollWidth - 4;
    setEdges((current) =>
      current.overflow === overflow && current.start === start && current.end === end ? current : { overflow, start, end },
    );
  }, []);

  useEffect(() => {
    measure();
    if (!listRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [measure, section.items.length]);

  const scroll = (direction: 1 | -1) => {
    const list = listRef.current;
    list?.scrollBy({ left: direction * list.clientWidth * 0.85, behavior: 'smooth' });
  };

  // Setas movem o foco entre cards (controle remoto e teclado).
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const links = [...event.currentTarget.querySelectorAll('a')];
    const next = links[links.indexOf(document.activeElement as HTMLAnchorElement) + step];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  return (
    <section aria-labelledby={titleId} className="ui-row min-w-0">
      <div className="mb-3 flex min-h-10 items-center justify-between gap-3">
        <h2 id={titleId} className="text-lg font-semibold">
          {section.title}
        </h2>
        {edges.overflow && (
          <div className="flex gap-1">
            <IconButton label={`Anteriores em ${section.title}`} disabled={edges.start} onClick={() => scroll(-1)}>
              <ChevronLeft aria-hidden className="size-5" />
            </IconButton>
            <IconButton label={`Próximos em ${section.title}`} disabled={edges.end} onClick={() => scroll(1)}>
              <ChevronRight aria-hidden className="size-5" />
            </IconButton>
          </div>
        )}
      </div>
      <ul
        ref={listRef}
        onScroll={measure}
        onKeyDown={onKeyDown}
        aria-label={`Carrossel: ${section.title}. Use as setas para navegar.`}
        className="ui-row-list -mx-1 flex snap-x snap-proximity gap-4 overflow-x-auto scroll-px-1 px-1 pt-1 pb-3"
      >
        {section.items.map((item) => {
          const play = continuing && can('playback.watch');
          return (
            <li key={item.id} className={wide ? 'w-64 shrink-0 snap-start sm:w-72' : 'w-36 shrink-0 snap-start sm:w-44'}>
              <DraggableMedia item={item}>
                <MediaCard item={item} wide={wide} playable={play} to={play ? watchLink(item) : detailLink(item)} />
              </DraggableMedia>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
