import { Info, ListVideo, Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonClass } from '@/components/ui/button';
import { Progress } from '@/components/ui/display';
import { useCan } from '@/features/auth/session';
import { Artwork } from '@/features/media/Artwork';
import { detailLink, episodeCode, watchLink } from '@/features/media/logic';
import type { MediaCardData } from '@/lib/types';
import { isResuming, minutesLeft } from './logic';

/** Uma obra só: a que a pessoa está vendo ou, sem nenhuma, a chegada mais recente. */
export function Hero({ item }: { item: MediaCardData }) {
  const can = useCan();
  const isSeries = item.type === 'SERIES';
  const resuming = isResuming(item);
  const canPlay = can('playback.watch') && !isSeries;
  const left = minutesLeft(item);
  const image = item.backdropUrl ?? item.posterUrl;
  const facts = [
    item.type === 'EPISODE' && item.seasonNumber != null && item.episodeNumber != null
      ? episodeCode(item.seasonNumber, item.episodeNumber)
      : item.year,
    resuming ? (left ? `Faltam ${left} min` : null) : item.runtimeMinutes ? `${item.runtimeMinutes} min` : null,
    resuming ? null : 'Chegou há pouco',
  ].filter(Boolean);

  return (
    <section
      aria-label={resuming ? 'Continue assistindo' : 'Chegou há pouco'}
      data-poster={(!item.backdropUrl && item.posterUrl) || undefined}
      className="ui-resume"
    >
      <Link
        to={canPlay ? watchLink(item) : detailLink(item)}
        tabIndex={-1}
        aria-hidden
        className="ui-resume-art relative block overflow-hidden rounded-sm bg-surface"
        style={{ aspectRatio: item.backdropUrl || !item.posterUrl ? '16 / 9' : '2 / 3' }}
      >
        <Artwork src={image} title={item.title} showTitle={false} />
        {resuming && (
          <span className="absolute inset-x-0 bottom-0">
            <Progress value={item.progressPercent!} label={`Assistido: ${Math.round(item.progressPercent!)}%`} />
          </span>
        )}
      </Link>
      <div className="min-w-0">
        <h2 className="title-card line-clamp-4 text-4xl font-bold break-words sm:text-5xl xl:text-6xl">{item.title}</h2>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {facts.map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </p>
        {item.overview && <p className="mt-3 line-clamp-3 max-w-prose text-sm leading-relaxed">{item.overview}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          {canPlay && (
            <Link to={watchLink(item)} className={buttonClass('primary', 'lg')}>
              <Play aria-hidden className="size-5 fill-current" />
              {resuming ? 'Continuar' : 'Assistir'}
            </Link>
          )}
          <Link to={detailLink(item)} className={buttonClass(canPlay ? 'secondary' : 'primary', 'lg')}>
            {isSeries ? <ListVideo aria-hidden className="size-5" /> : <Info aria-hidden className="size-5" />}
            {isSeries ? 'Ver episódios' : 'Detalhes'}
          </Link>
        </div>
      </div>
    </section>
  );
}
