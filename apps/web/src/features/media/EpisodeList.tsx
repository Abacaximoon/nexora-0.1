import { Check, Download, Pencil, Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, IconButton, buttonClass } from '@/components/ui/button';
import { Badge, Progress } from '@/components/ui/display';
import { formatDate } from '@/lib/format';
import type { Episode } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Artwork } from './Artwork';
import { downloadLink, watchEpisodeLink } from './logic';

export function EpisodeList({
  episodes,
  canWatch,
  canDownload = false,
  onEdit,
}: {
  episodes: Episode[];
  canWatch: boolean;
  canDownload?: boolean;
  onEdit?: (episode: Episode) => void;
}) {
  return (
    <ol className="divide-y divide-line">
      {episodes.map((episode) => {
        const title = episode.title || `Episódio ${episode.number}`;
        const unavailable = episode.availability === 'UNAVAILABLE';
        const completed = episode.progress?.completed;
        const reason = unavailable ? 'Arquivo indisponível no momento.' : !canWatch ? 'Seu papel não permite assistir.' : null;
        const reasonId = `motivo-${episode.id}`;
        return (
          <li key={episode.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:gap-4">
            <div aria-hidden className={cn('relative aspect-video w-full shrink-0 self-start overflow-hidden rounded-md bg-surface sm:w-44', unavailable && 'opacity-40')}>
              <Artwork src={episode.stillUrl} title={title} showTitle={false} />
              {episode.progress && !completed && (
                <div className="absolute inset-x-0 bottom-0">
                  <Progress value={episode.progress.percentage} label={`Assistido: ${episode.progress.percentage}%`} />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-sans text-sm font-semibold tracking-normal break-words">
                <span className="mr-2 text-muted tabular-nums">{episode.number}</span>
                {title}
              </h3>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                {episode.runtimeMinutes ? <span>{episode.runtimeMinutes} min</span> : null}
                {/* Meio-dia evita que o fuso mude o dia. */}
                {episode.airDate && <span>{formatDate(`${episode.airDate}T12:00:00`).split(',')[0]}</span>}
                {completed && (
                  <Badge tone="success">
                    <Check aria-hidden className="size-3" /> Assistido
                  </Badge>
                )}
                {episode.progress && !completed && <span>{episode.progress.percentage}% assistido</span>}
                {unavailable && <Badge tone="danger">Indisponível</Badge>}
              </p>
              {episode.overview && <p className="mt-1.5 line-clamp-3 text-sm text-muted">{episode.overview}</p>}
              {reason && (
                <p id={reasonId} className="mt-1 text-xs text-muted">
                  {reason}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1 self-start">
              {reason ? (
                <Button size="sm" disabled aria-describedby={reasonId} icon={<Play aria-hidden className="size-4" />}>
                  Assistir
                </Button>
              ) : (
                <Link to={watchEpisodeLink(episode.id)} className={buttonClass('secondary', 'sm')} aria-label={`Assistir episódio ${episode.number}: ${title}`}>
                  <Play aria-hidden className="size-4" />
                  Assistir
                </Link>
              )}
              {canDownload && episode.playableFileId && !unavailable && (
                <a
                  href={downloadLink(episode.playableFileId)}
                  download
                  aria-label={`Baixar episódio ${episode.number}`}
                  title={`Baixar episódio ${episode.number}`}
                  className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg md:size-10"
                >
                  <Download aria-hidden className="size-4" />
                </a>
              )}
              {onEdit && (
                <IconButton label={`Editar episódio ${episode.number}`} onClick={() => onEdit(episode)}>
                  <Pencil aria-hidden className="size-4" />
                </IconButton>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
