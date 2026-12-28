import { Bookmark, Heart, Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Progress } from '@/components/ui/display';
import { Artwork } from '@/features/media/Artwork';
import { episodeCode } from '@/features/media/logic';
import type { MediaCardData } from '@/lib/types';
import { cn } from '@/lib/utils';

export type CardSize = 'sm' | 'md' | 'lg';

export interface MediaCardProps {
  item: MediaCardData;
  /** Sem destino, o card é apenas informativo. */
  to?: string;
  aspect?: string;
  /** Card horizontal (imagem de fundo), usado em BACKDROP e "continuar assistindo". */
  wide?: boolean;
  size?: CardSize;
  /** Mostra o indicador de reprodução, para cards que abrem o player. */
  playable?: boolean;
  /** Ações fora do link. */
  footer?: ReactNode;
}

const TEXT_SIZE: Record<CardSize, string> = { sm: 'text-xs', md: 'text-sm', lg: 'text-base' };

function Indicator({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span role="img" aria-label={label} title={label} className="flex size-7 items-center justify-center rounded-sm bg-bg/85">
      {children}
    </span>
  );
}

export function MediaCard({ item, to, aspect, wide = false, size = 'md', playable = false, footer }: MediaCardProps) {
  const image = wide ? (item.backdropUrl ?? item.posterUrl) : (item.posterUrl ?? item.backdropUrl);
  const unavailable = item.availability === 'UNAVAILABLE';
  const isEpisode = item.type === 'EPISODE' && item.seasonNumber != null && item.episodeNumber != null;
  const details = [
    isEpisode ? episodeCode(item.seasonNumber!, item.episodeNumber!) : item.year,
    item.runtimeMinutes ? `${item.runtimeMinutes} min` : null,
    item.contentRating,
  ]
    .filter(Boolean)
    .join(' · ');

  const content = (
    <>
      <div
        className="ui-card-art relative overflow-hidden rounded-md border border-line bg-surface transition-[border-color] group-hover:border-line-strong"
        style={{ aspectRatio: aspect ?? (wide ? '16 / 9' : '2 / 3') }}
      >
        <Artwork src={image} title={item.title} className={cn(unavailable && 'opacity-40')} />
        <div className="absolute top-2 right-2 flex gap-1">
          {item.isFavorite && (
            <Indicator label="Favorito">
              <Heart aria-hidden className="size-4 fill-current text-danger" />
            </Indicator>
          )}
          {item.isInWatchlist && (
            <Indicator label="Na sua lista">
              <Bookmark aria-hidden className="size-4 fill-current text-[#9dbdff]" />
            </Indicator>
          )}
        </div>
        {playable && !unavailable && (
          <span aria-hidden className="absolute bottom-3 left-2 flex size-9 items-center justify-center rounded-full bg-bg/80">
            <Play className="size-4 fill-current" />
          </span>
        )}
        {unavailable && (
          <Badge tone="danger" className="absolute bottom-2 left-2 bg-bg/90">
            Indisponível
          </Badge>
        )}
        {item.progressPercent != null && item.progressPercent > 0 && (
          <div className="absolute inset-x-0 bottom-0">
            <Progress value={item.progressPercent} label={`Assistido: ${Math.round(item.progressPercent)}%`} />
          </div>
        )}
      </div>
      <h3 className={cn('mt-2 line-clamp-2 font-sans font-medium tracking-normal break-words', TEXT_SIZE[size])}>{item.title}</h3>
      {details && <p className="text-xs text-muted">{details}</p>}
    </>
  );

  return (
    <article className="ui-card min-w-0">
      {to ? (
        <Link to={to} draggable={false} className="group block rounded-md">
          {content}
        </Link>
      ) : (
        content
      )}
      {footer}
    </article>
  );
}
