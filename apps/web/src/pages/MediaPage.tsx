import { Bookmark, Download, Heart, Pencil, Play, ScanSearch } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Button, buttonClass } from '@/components/ui/button';
import { Progress, Skeleton } from '@/components/ui/display';
import { SectionTitle } from '@/components/ui/headers';
import { Select } from '@/components/ui/select';
import { ErrorState, Notice } from '@/components/ui/states';
import { useCan } from '@/features/auth/session';
import { Artwork } from '@/features/media/Artwork';
import { EpisodeEditDialog, MediaEditDialog } from '@/features/media/EditDialogs';
import { EpisodeList } from '@/features/media/EpisodeList';
import { LooseEpisodes } from '@/features/media/LooseEpisodes';
import { downloadLink, episodeCode, findContinueEpisode, getResumeDecision, orderSeasons, watchEpisodeLink } from '@/features/media/logic';
import { useMediaDetail, useSetFlag } from '@/features/media/queries';
import { StaleNotice } from '@/features/media/StaleNotice';
import { TechnicalSheet, versionLabel } from '@/features/media/TechnicalSheet';
import { CastList } from '@/features/tmdb/CastList';
import { ratingLabel } from '@/features/media/rating';
import { EngineIdentifyDialog } from '@/features/metadata/engine/EngineIdentifyDialog';
import { STATUS_LABEL } from '@/features/metadata/engine/itemShared';
import { Attribution } from '@/features/metadata/engine/StatusSection';
import { isLinked } from '@/features/metadata/linked';
import { TmdbItemPanel } from '@/features/tmdb/TmdbItemPanel';
import { SeriesCoverGuide } from '@/features/tvmaze/SeriesCoverGuide';
import { TvmazeAttribution } from '@/features/tvmaze/TvmazeAttribution';
import { TvmazeItemPanel } from '@/features/tvmaze/TvmazeItemPanel';
import { formatClock, formatDuration, plural } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { Episode, MediaDetail } from '@/lib/types';
import { cn } from '@/lib/utils';

export function MediaPage() {
  const { id = '' } = useParams();
  const media = useMediaDetail(id);
  useDocumentTitle(media.data?.title ?? 'Detalhes');

  if (media.isPending) {
    return (
      <div role="status" className="flex flex-col gap-6">
        <span className="sr-only">Carregando detalhes</span>
        <Skeleton className="h-80" />
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-24" />
      </div>
    );
  }
  // Uma falha ao atualizar não apaga o que já está na tela.
  if (!media.data) return <ErrorState title="Não foi possível abrir esta mídia" error={media.error} onRetry={() => void media.refetch()} />;
  return (
    <>
      {media.isError && (
        <div className="mb-8">
          <StaleNotice onRetry={() => void media.refetch()} />
        </div>
      )}
      <Detail key={media.data.id} media={media.data} />
    </>
  );
}

function Detail({ media }: { media: MediaDetail }) {
  const can = useCan();
  const setFlag = useSetFlag();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);
  const [editingEpisode, setEditingEpisode] = useState<Episode | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [searchingTvmaze, setSearchingTvmaze] = useState(false);
  const [identifying, setIdentifying] = useState(false);

  const canWatch = can('playback.watch');
  const canEdit = can('media.edit_metadata');
  const isSeries = media.type === 'SERIES';

  const seasons = orderSeasons(media.series?.seasons ?? []);
  const featured = findContinueEpisode(seasons);
  const season =
    seasons.find((entry) => String(entry.number) === params.get('season')) ??
    seasons.find((entry) => entry.number === featured?.seasonNumber) ??
    seasons[0];

  const version =
    media.versions.find((entry) => entry.id === versionId) ??
    media.versions.find((entry) => entry.file?.id === media.playableFileId) ??
    media.versions[0];
  const file = version?.file?.availability === 'AVAILABLE' ? version.file : null;
  const resume = getResumeDecision(media.progress, media.progress?.durationSeconds);
  const watchTarget = file
    ? `/watch/media/${media.id}${file.id !== media.playableFileId ? `?fileId=${file.id}` : ''}`
    : null;
  const watchLabel =
    resume.kind === 'resume' ? `Continuar de ${formatClock(resume.position)}` : media.progress?.completed ? 'Assistir novamente' : 'Assistir';

  const featuredStarted = featured?.progress && !featured.progress.completed;
  const chips = [
    media.year,
    !isSeries && media.runtimeMinutes ? formatDuration(media.runtimeMinutes * 60) : null,
    isSeries && seasons.length ? plural(seasons.filter((entry) => entry.number > 0).length || seasons.length, 'temporada', 'temporadas') : null,
    media.contentRating,
    media.rating ? ratingLabel(media.rating) : null,
  ].filter(Boolean);

  const unavailable = media.availability === 'UNAVAILABLE';

  return (
    <article>
      <div className="relative -mx-4 -mt-6 mb-8 overflow-hidden sm:-mx-6 lg:-mx-10">
        {media.backdropUrl && (
          <div aria-hidden className="absolute inset-0">
            <Artwork src={media.backdropUrl} title={media.title} showTitle={false} />
          </div>
        )}
        {media.backdropUrl && <div aria-hidden className="ui-detail-shade absolute inset-0" />}
        <div className={cn('relative flex flex-col items-start justify-end gap-6 px-4 pb-6 pt-10 sm:flex-row sm:items-end sm:justify-start sm:px-6 lg:px-10', media.backdropUrl && 'sm:min-h-[26rem]')}>
          <div className="aspect-2/3 w-32 shrink-0 overflow-hidden rounded-sm bg-surface sm:w-48">
            <Artwork src={media.posterUrl} title={media.title} alt={`Pôster de ${media.title}`} />
          </div>
          <div className="min-w-0 max-w-3xl">
            <h1 className="text-4xl font-bold break-words sm:text-5xl lg:text-6xl">{media.title}</h1>
            {media.originalTitle && media.originalTitle !== media.title && <p className="mt-1 text-muted">{media.originalTitle}</p>}
            {media.tagline && <p className="mt-2 text-sm italic">{media.tagline}</p>}
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {chips.map((chip) => (
                <span key={chip}>{chip}</span>
              ))}
            </p>
            <ul aria-label="Gêneros" className="mt-2 flex flex-wrap gap-1.5">
              {media.genres.map((genre) => (
                <li key={genre}>
                  <Link to={`/explore?genre=${encodeURIComponent(genre)}`} className="flex min-h-8 items-center rounded-sm bg-surface-2/80 px-2.5 text-xs hover:bg-surface-2">
                    {genre}
                  </Link>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {canWatch && !isSeries && watchTarget && (
                <Link to={watchTarget} className={buttonClass('primary', 'lg')}>
                  <Play aria-hidden className="size-5 fill-current" />
                  {watchLabel}
                </Link>
              )}
              {canWatch && isSeries && featured && (
                <Link to={watchEpisodeLink(featured.id)} className={buttonClass('primary', 'lg')}>
                  <Play aria-hidden className="size-5 fill-current" />
                  {featuredStarted ? 'Continuar' : 'Assistir'} {episodeCode(featured.seasonNumber, featured.number)}
                </Link>
              )}
              <Button
                size="lg"
                aria-pressed={media.isFavorite}
                onClick={() => setFlag.mutate({ id: media.id, flag: 'favorite', on: !media.isFavorite })}
                icon={<Heart aria-hidden className={cn('size-5', media.isFavorite && 'fill-current text-danger')} />}
              >
                Favorito
              </Button>
              <Button
                size="lg"
                aria-pressed={media.isInWatchlist}
                onClick={() => setFlag.mutate({ id: media.id, flag: 'watchlist', on: !media.isInWatchlist })}
                icon={<Bookmark aria-hidden className={cn('size-5', media.isInWatchlist && 'fill-current text-accent')} />}
              >
                Minha lista
              </Button>
              {file && !isSeries && can('media.download') && (
                <a href={downloadLink(file.id)} download className={buttonClass('ghost', 'lg')}>
                  <Download aria-hidden className="size-5" />
                  Baixar
                </a>
              )}
              {canEdit && (
                <Button size="lg" variant="ghost" onClick={() => setEditing(true)} icon={<Pencil aria-hidden className="size-5" />}>
                  Editar
                </Button>
              )}
            </div>
            {!isSeries && media.progress && !media.progress.completed && (
              <div className="mt-3 max-w-sm">
                <Progress value={media.progress.percentage} label={`Assistido: ${media.progress.percentage}%`} />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        {(unavailable || (!isSeries && !file)) && (
          <Notice tone="warning">Arquivo indisponível no momento. Os dados da obra continuam aqui.</Notice>
        )}
        {!canWatch && <Notice>Seu papel não permite assistir.</Notice>}
        {canEdit &&
          media.tvmaze &&
          !media.posterUrl &&
          !isLinked(media.tmdb, media.tmdb?.tmdbId) &&
          !isLinked(media.tvmaze, media.tvmaze.tvmazeId) && (
            <SeriesCoverGuide
              enabled={media.tvmaze.ready === true}
              canConfigure={can('settings.manage')}
              settingsHref="/admin/metadata"
              busy={false}
              onSearch={() => setSearchingTvmaze(true)}
            />
          )}
      </div>

      <div className={cn('mt-4 grid gap-10', !isSeries && version && 'lg:grid-cols-[minmax(0,1fr)_22rem]')}>
        <section aria-label="Sinopse" className="max-w-3xl">
          <SectionTitle>Sinopse</SectionTitle>
          <p className="leading-relaxed whitespace-pre-line text-fg/90">{media.overview || (canEdit ? 'Esta obra ainda não tem sinopse. Use Editar para escrever uma.' : 'Esta obra ainda não tem sinopse.')}</p>
          <p className="mt-4 text-sm text-muted">
            Biblioteca:{' '}
            <Link to={`/libraries/${media.libraryId}`} className="underline">
              {media.libraryName}
            </Link>
          </p>
        </section>
        {!isSeries && version && (
          <section aria-label="Ficha técnica">
            <SectionTitle>Ficha técnica</SectionTitle>
            {media.versions.length > 1 && (
              <Select
                aria-label="Versão"
                className="mb-2"
                value={version.id}
                onChange={setVersionId}
                options={media.versions.map((entry) => ({
                  value: entry.id,
                  label: versionLabel(entry) + (entry.file?.availability === 'AVAILABLE' ? '' : ' (indisponível)'),
                }))}
              />
            )}
            <TechnicalSheet version={version} />
          </section>
        )}
      </div>

      {isSeries && (
        <section aria-label="Episódios" className="mt-10 max-w-5xl">
          <SectionTitle
            actions={
              seasons.length > 1 && season ? (
                <Select
                  aria-label="Temporada"
                  className="w-52"
                  value={String(season.number)}
                  onChange={(value) => setParams({ season: value }, { replace: true, preventScrollReset: true })}
                  options={seasons.map((entry) => ({
                    value: String(entry.number),
                    label: entry.number === 0 ? 'Especiais' : `Temporada ${entry.number}`,
                  }))}
                />
              ) : undefined
            }
          >
            {season?.number === 0 ? 'Especiais' : season ? `Temporada ${season.number}` : 'Episódios'}
          </SectionTitle>
          {(season?.posterUrl || season?.overview) && (
            <div className="mb-2 flex items-start gap-3">
              {/* Temporada sem capa própria usa o pôster da série. */}
              {(season.posterUrl || media.posterUrl) && (
                <div className="aspect-2/3 w-20 shrink-0 overflow-hidden rounded-md bg-surface">
                  <Artwork src={season.posterUrl || media.posterUrl} title={`Temporada ${season.number}`} showTitle={false} />
                </div>
              )}
              {season.overview && <p className="max-w-3xl text-sm text-muted">{season.overview}</p>}
            </div>
          )}
          {season && season.episodes.length ? (
            <EpisodeList episodes={season.episodes} canWatch={canWatch} canDownload={can('media.download')} onEdit={canEdit ? setEditingEpisode : undefined} />
          ) : (
            <p className="text-sm text-muted">Nenhum episódio indexado.</p>
          )}
        </section>
      )}

      {canEdit && media.tvmaze && (
        <LooseEpisodes
          mediaId={media.id}
          known={new Set(seasons.flatMap((entry) => entry.episodes.map((episode) => `${entry.number}:${episode.number}`)))}
        />
      )}
      <CastList cast={media.cast ?? []} />
      {media.attribution && (
        <div className="mt-4">
          <TvmazeAttribution workUrl={media.attribution.url} licenseUrl={media.attribution.licenseUrl} />
        </div>
      )}
      {media.engine && media.engine.attribution.length > 0 && (
        <div className="mt-4">
          <Attribution state={media.engine} />
        </div>
      )}
      {canEdit && (
        <section aria-label="Identificação da obra" className="mt-10 max-w-3xl">
          <SectionTitle>Identificação</SectionTitle>
          <p className="mb-3 text-sm text-muted">
            {media.engine ? STATUS_LABEL[media.engine.status] : 'Confira de qual obra vêm os dados.'}
          </p>
          <Button onClick={() => setIdentifying(true)} icon={<ScanSearch aria-hidden className="size-4" />}>
            Corrigir identificação
          </Button>
        </section>
      )}
      {identifying && <EngineIdentifyDialog mediaId={media.id} onClose={() => setIdentifying(false)} />}
      {canEdit && <TvmazeItemPanel media={media} searching={searchingTvmaze} onSearchingChange={setSearchingTvmaze} />}
      {canEdit && <TmdbItemPanel media={media} />}

      {editing && <MediaEditDialog media={media} onClose={() => setEditing(false)} />}
      {editingEpisode && <EpisodeEditDialog episode={editingEpisode} onClose={() => setEditingEpisode(null)} />}
    </article>
  );
}
