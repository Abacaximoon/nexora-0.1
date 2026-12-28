import { useQuery } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, buttonClass } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { findNextEpisode } from '@/features/media/logic';
import { useEpisodeDetail, useMediaDetail } from '@/features/media/queries';
import { Player } from '@/features/player/Player';
import { ApiError, apiFetch } from '@/lib/api';
import { useDocumentTitle } from '@/lib/hooks';
import type { Episode, PlayableType, PlaybackInfo } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

function errorReason(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'Sua conta não tem permissão para reproduzir esta mídia.';
    if (error.status === 404) return 'Mídia não encontrada ou sem acesso.';
    if (error.status === 410 || error.code === 'MEDIA_UNAVAILABLE') return 'O arquivo está indisponível no momento.';
  }
  return getErrorMessage(error);
}

export default function WatchPage({ type }: { type: PlayableType }) {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const fileId = params.get('fileId');
  const navigate = useNavigate();
  const location = useLocation();
  const stageRef = useRef<HTMLDivElement>(null);
  const isEpisode = type === 'EPISODE';

  const playback = useQuery({
    queryKey: ['playback', type, id, fileId],
    queryFn: ({ signal }) => {
      const base = isEpisode ? 'episodes' : 'media';
      const query = fileId ? `?fileId=${encodeURIComponent(fileId)}` : '';
      return apiFetch<PlaybackInfo>(`/api/${base}/${encodeURIComponent(id)}/playback${query}`, { signal });
    },
    // Sempre atual ao entrar (retomada), e nunca refeita durante a reprodução.
    gcTime: 0,
    staleTime: Infinity,
    refetchOnReconnect: false,
  });

  const episode = useEpisodeDetail(isEpisode ? id : undefined);
  const seriesId = episode.data?.series.id;
  const media = useMediaDetail(isEpisode ? seriesId : id);

  const nextEpisode = isEpisode && media.data?.series ? findNextEpisode(media.data.series.seasons, id) : null;
  const backTo = isEpisode ? (seriesId ? `/media/${seriesId}` : '/') : `/media/${id}`;
  const versions = isEpisode ? episode.data?.versions : media.data?.versions;

  useDocumentTitle(playback.data ? [playback.data.title, playback.data.subtitle].filter(Boolean).join(' · ') : 'Player');

  const onNext = useCallback(
    (next: Episode) => void navigate(`/watch/episode/${next.id}`, { replace: true, state: { autostart: true } }),
    [navigate],
  );

  return (
    // O palco permanece entre episódios, preservando a tela cheia.
    <div ref={stageRef} className="player-stage fixed inset-0 overflow-hidden bg-[#030306]">
      {playback.data ? (
        <Player
          key={`${type}:${id}:${playback.data.fileId}`}
          playableType={type}
          playableId={id}
          playback={playback.data}
          version={versions?.find((version) => version.file?.id === playback.data.fileId)}
          backTo={backTo}
          nextEpisode={nextEpisode}
          stageRef={stageRef}
          autostart={(location.state as { autostart?: boolean } | null)?.autostart === true}
          onNext={onNext}
        />
      ) : (
        <main className="flex size-full flex-col items-center justify-center gap-4 p-6 text-center">
          {playback.isError ? (
            <div role="alert" className="flex flex-col items-center gap-4">
              <h1 className="text-2xl font-bold">Não é possível reproduzir</h1>
              <p className="max-w-md text-sm text-muted">{errorReason(playback.error)}</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="primary" onClick={() => void playback.refetch()}>
                  Tentar novamente
                </Button>
                <Link to={backTo} className={buttonClass()}>
                  {backTo === '/' ? 'Ir para o início' : 'Voltar ao detalhe'}
                </Link>
              </div>
            </div>
          ) : (
            <>
              <Spinner className="size-10" label="Preparando reprodução" />
              <Link to={backTo} className={buttonClass('ghost')}>
                Cancelar
              </Link>
            </>
          )}
        </main>
      )}
    </div>
  );
}
