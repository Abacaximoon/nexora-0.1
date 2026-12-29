import { motion } from 'framer-motion';
import { Bookmark, ChevronLeft, ChevronRight, Info, ListVideo, Pause, Play } from 'lucide-react';
import { useEffect, useState, type FocusEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, IconButton, buttonClass } from '@/components/ui/button';
import { Progress } from '@/components/ui/display';
import { useCan, useCurrentUser } from '@/features/auth/session';
import { Artwork } from '@/features/media/Artwork';
import { detailLink, episodeCode, watchLink } from '@/features/media/logic';
import { useSetFlag } from '@/features/media/queries';
import { useMediaQuery } from '@/lib/hooks';
import type { MediaCardData } from '@/lib/types';
import { cn } from '@/lib/utils';
import { hueFrom } from '@/features/libraries/logic';

const INTERVAL = 8000;

function Backdrop({ item }: { item: MediaCardData }) {
  const hue = hueFrom(item.title);
  const image = item.backdropUrl ?? item.posterUrl;
  return (
    <div
      aria-hidden
      className="absolute inset-0 overflow-hidden"
      // Sem arte, o fundo é um gradiente com cor derivada do título.
      style={{ background: `radial-gradient(120% 90% at 80% 10%, hsl(${hue} 70% 32%), hsl(${hue + 30} 55% 12%) 70%)` }}
    >
      {image && (
        <Artwork
          src={image}
          title={item.title}
          showTitle={false}
          // Só com pôster: desfocado, para servir de cor ambiente.
          className={cn(!item.backdropUrl && 'scale-125 opacity-60 blur-2xl')}
        />
      )}
    </div>
  );
}

export function Hero({ items }: { items: MediaCardData[] }) {
  const can = useCan();
  const setFlag = useSetFlag();
  const profileReduce = useCurrentUser().preferences?.reduceMotion ?? false;

  const systemReduce = useMediaQuery('(prefers-reduced-motion: reduce)');
  const still = profileReduce || systemReduce;

  const [selected, setSelected] = useState(0);
  const [paused, setPaused] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const count = items.length;
  const index = Math.min(selected, count - 1);
  const rotating = count > 1 && !still && !paused && !engaged;

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setTimeout(() => setSelected((index + 1) % count), INTERVAL);
    return () => window.clearTimeout(timer);
  }, [rotating, index, count]);

  const item = items[index];
  if (!item) return null;

  const go = (next: number) => setSelected((next + count) % count);
  const onBlur = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setEngaged(false);
  };

  const isEpisode = item.type === 'EPISODE';
  const isSeries = item.type === 'SERIES';
  const resuming = (item.progressPercent ?? 0) > 0 && (item.progressPercent ?? 0) < 95;
  const meta = [
    isEpisode && item.seasonNumber != null && item.episodeNumber != null
      ? episodeCode(item.seasonNumber, item.episodeNumber)
      : item.year,
    item.runtimeMinutes ? `${item.runtimeMinutes} min` : null,
    item.contentRating,
    ...item.genres.slice(0, 3),
  ].filter(Boolean);

  return (
    <section
      aria-roledescription="carrossel"
      aria-label="Destaques"
      className="ui-hero relative isolate overflow-hidden rounded-xl border border-line"
      onPointerEnter={(event) => event.pointerType === 'mouse' && setEngaged(true)}
      onPointerLeave={() => setEngaged(false)}
      onFocus={() => setEngaged(true)}
      onBlur={onBlur}
    >
      <motion.div key={`art-${item.id}`} initial={{ opacity: 0.3 }} animate={{ opacity: 1 }} transition={{ duration: 0.7 }}>
        <Backdrop item={item} />
      </motion.div>
      <div aria-hidden className="ui-hero-shade absolute inset-0" />

      <div aria-live={rotating ? 'off' : 'polite'} className="relative flex min-h-[27rem] flex-col justify-end sm:min-h-[30rem] lg:min-h-[34rem]">
        <motion.div
          key={item.id}
          role="group"
          aria-roledescription="slide"
          aria-label={`${index + 1} de ${count}`}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className={cn('max-w-2xl p-5 sm:p-8 lg:p-10', count > 1 && 'pb-2 sm:pb-2 lg:pb-2')}
        >
          <p className="text-xs font-semibold tracking-widest text-[#b9ccff] uppercase">
            {resuming ? 'Continue de onde parou' : 'Em destaque'} · {item.libraryName}
          </p>
          <h2 className="mt-2 line-clamp-3 text-3xl font-extrabold break-words sm:text-4xl lg:text-5xl">{item.title}</h2>
          {meta.length > 0 && <p className="mt-3 text-sm">{meta.join('  ·  ')}</p>}
          {item.overview && <p className="mt-3 line-clamp-2 max-w-xl text-sm text-fg/85 sm:line-clamp-3 sm:text-base">{item.overview}</p>}
          {resuming && (
            <div className="mt-4 max-w-xs">
              <Progress value={item.progressPercent!} label={`Assistido: ${Math.round(item.progressPercent!)}%`} />
            </div>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            {can('playback.watch') && !isSeries && (
              <Link to={watchLink(item)} className={buttonClass('primary', 'lg')}>
                <Play aria-hidden className="size-5 fill-current" />
                {resuming ? 'Continuar' : 'Assistir'}
              </Link>
            )}
            <Link to={detailLink(item)} className={buttonClass(isSeries ? 'primary' : 'secondary', 'lg')}>
              {isSeries ? <ListVideo aria-hidden className="size-5" /> : <Info aria-hidden className="size-5" />}
              {isSeries ? 'Ver episódios' : 'Detalhes'}
            </Link>
            {!isEpisode && (
              <Button
                size="lg"
                aria-pressed={item.isInWatchlist}
                disabled={setFlag.isPending}
                onClick={() => setFlag.mutate({ id: item.mediaItemId ?? item.id, flag: 'watchlist', on: !item.isInWatchlist })}
                icon={<Bookmark aria-hidden className={cn('size-5', item.isInWatchlist && 'fill-current')} />}
              >
                Minha lista
              </Button>
            )}
          </div>
        </motion.div>

        {count > 1 && (
          <div className="flex flex-wrap items-center px-3 pb-3 sm:gap-1 sm:justify-end sm:px-6">
            {items.map((entry, position) => (
              <button
                key={entry.id}
                type="button"
                aria-label={`Destaque ${position + 1}: ${entry.title}`}
                aria-current={position === index ? 'true' : undefined}
                onClick={() => go(position)}
                className="flex size-6 items-center justify-center rounded-full sm:size-8"
              >
                <span className={cn('h-2 rounded-full transition-all', position === index ? 'brand-gradient w-6' : 'w-2 bg-fg/45')} />
              </button>
            ))}
            <IconButton label="Destaque anterior" tooltip={false} onClick={() => go(index - 1)}>
              <ChevronLeft aria-hidden className="size-5" />
            </IconButton>
            {!still && (
              <IconButton
                label={paused ? 'Retomar rotação dos destaques' : 'Pausar rotação dos destaques'}
                tooltip={false}
                onClick={() => setPaused((value) => !value)}
              >
                {paused ? <Play aria-hidden className="size-4" /> : <Pause aria-hidden className="size-4" />}
              </IconButton>
            )}
            <IconButton label="Próximo destaque" tooltip={false} onClick={() => go(index + 1)}>
              <ChevronRight aria-hidden className="size-5" />
            </IconButton>
          </div>
        )}
      </div>
    </section>
  );
}
