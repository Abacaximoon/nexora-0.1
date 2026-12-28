import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Captions,
  Info,
  Keyboard,
  Maximize,
  Minimize,
  MoreHorizontal,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import { Button, buttonClass } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { sessionKey } from '@/features/auth/session';
import { episodeCode, getResumeDecision } from '@/features/media/logic';
import { invalidateCatalog } from '@/features/media/queries';
import { ApiError, apiFetch } from '@/lib/api';
import { formatClock } from '@/lib/format';
import { useMediaQuery } from '@/lib/hooks';
import type { MediaVersionInfo, NextEpisode, PlayableType, PlaybackInfo } from '@/lib/types';
import { cn } from '@/lib/utils';
import { CaptionsPanel, HelpPanel, InfoPanel, Panel, SettingsPanel, subtitleLabel, type PanelName } from './Panels';
import { usePlayerPrefs } from './prefs';
import { createProgressSaver } from './progressSaver';
import { focusKind, resolveShortcut, type PlayerAction } from './shortcuts';
import { useVideoSource } from './useVideoSource';

const SAVE_EVERY_MS = 5000;
const HIDE_AFTER_MS = 3000;
const COUNTDOWN_SECONDS = 10;
const MAX_FORMAT_RETRIES = 3;
const SAVE_TIMEOUT_MS = 15_000;
const PANEL_TITLES: Record<PanelName, string> = {
  captions: 'Legendas',
  settings: 'Configurações',
  info: 'Informações técnicas',
  help: 'Atalhos de teclado',
  more: 'Mais opções',
};

type WebkitDocument = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

export interface PlayerProps {
  playableType: PlayableType;
  playableId: string;
  playback: PlaybackInfo;
  version: MediaVersionInfo | undefined;
  backTo: string;
  nextEpisode: NextEpisode | null;
  stageRef: RefObject<HTMLDivElement | null>;
  autostart: boolean;
  onNext: (episode: NextEpisode) => void;
}

function nextDetails(episode: NextEpisode): string {
  const minutes = episode.runtimeMinutes ?? (episode.durationSeconds ? Math.round(episode.durationSeconds / 60) : null);
  const { progress } = episode;
  return [
    minutes ? `${minutes} min` : null,
    progress && !progress.completed && progress.positionSeconds > 0 ? `continua de ${formatClock(progress.positionSeconds)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function ControlButton({ label, onClick, children, expanded }: { label: string; onClick: () => void; children: ReactNode; expanded?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-white/15 aria-expanded:bg-white/20"
    >
      {children}
    </button>
  );
}

export function Player({ playableType, playableId, playback, version, backTo, nextEpisode, stageRef, autostart, onNext }: PlayerProps) {
  const client = useQueryClient();
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const panelOpener = useRef<HTMLElement | null>(null);
  const resumeAfterRetry = useRef(false);
  const narrow = useMediaQuery('(max-width: 639px)');
  const [prefs, updatePrefs] = usePlayerPrefs();
  const [resume] = useState(() => getResumeDecision(playback.resume, playback.durationSeconds));

  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(playback.durationSeconds ?? 0);
  const [buffered, setBuffered] = useState(0);
  const [rate, setRate] = useState(1);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState<{ message: string; network: boolean } | null>(null);
  const [formatFailures, setFormatFailures] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [ended, setEnded] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [progressWarning, setProgressWarning] = useState(false);
  const [subtitle, setSubtitle] = useState<string | null>(
    () => playback.subtitleTracks.find((track) => track.url && (track.isForced || track.isDefault))?.id ?? null,
  );

  // Valores lidos por eventos que podem ocorrer quando o <video> já foi descarregado.
  const positionRef = useRef(0);
  const durationRef = useRef(playback.durationSeconds ?? 0);
  const pendingSeek = useRef(0);
  const readyRef = useRef(false);
  const hideTimer = useRef<number>(undefined);
  const hiddenAtTap = useRef(false);

  const tracks = playback.subtitleTracks.filter((track) => track.url);
  const pipSupported = document.pictureInPictureEnabled === true;
  const fullscreenSupported =
    document.fullscreenEnabled === true ||
    (document as { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled === true ||
    'webkitEnterFullscreen' in HTMLVideoElement.prototype;

  const warned = useRef(false);
  const [save] = useState(() =>
    createProgressSaver(
      { playableType, playableId },
      // Com prazo: uma chamada pendurada não pode travar a cadeia de gravações.
      (body) =>
        apiFetch('/api/progress', { method: 'PUT', body, keepalive: true, signal: AbortSignal.timeout(SAVE_TIMEOUT_MS) }),
      (cause) => {
        if (cause instanceof ApiError && cause.status === 401) client.setQueryData(sessionKey, null);
        else if (!warned.current) {
          warned.current = true;
          setProgressWarning(true);
        }
      },
    ),
  );

  const persist = useCallback(
    (options?: { ended?: boolean }) =>
      readyRef.current ? save(positionRef.current, durationRef.current, options) : Promise.resolve(),
    [save],
  );

  const onFatal = useCallback((message: string) => setError({ message, network: true }), []);
  const isHls = playback.method === 'HLS' || /\.m3u8($|\?)/i.test(playback.streamUrl);
  useVideoSource(videoRef, playback.streamUrl, isHls, attempt, onFatal);

  // Salva ao esconder/fechar a página e ao sair do player.
  useEffect(() => {
    const flush = () => void persist();
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      void persist().then(() => invalidateCatalog(client));
    };
  }, [persist, client]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => void persist(), SAVE_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [playing, persist]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = prefs.volume;
    video.muted = prefs.muted;
  }, [prefs.volume, prefs.muted]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      video.defaultPlaybackRate = rate;
      video.playbackRate = rate;
    }
  }, [rate, attempt]);

  const applySubtitle = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const elements = video.querySelectorAll('track');
    elements.forEach((element) => {
      if (element.track) element.track.mode = element.dataset.trackId === subtitle ? 'showing' : 'disabled';
    });
  }, [subtitle]);
  // `attempt` recria os elementos <track>.
  useEffect(applySubtitle, [applySubtitle, attempt]);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      const focused = document.activeElement;
      // Não esconde o controle em foco pelo teclado.
      const inPlayer = controlsRef.current?.contains(focused) || headerRef.current?.contains(focused);
      if (inPlayer && focused?.matches(':focus-visible')) return;
      setControlsVisible(false);
    }, HIDE_AFTER_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  const play = useCallback(() => {
    videoRef.current?.play().catch((cause: unknown) => {
      // Autoplay bloqueado volta ao botão grande; interrupções (pausa, troca de fonte) não.
      if (cause instanceof DOMException && cause.name === 'NotAllowedError') setStarted(false);
    });
  }, []);

  const start = useCallback(
    (from: number) => {
      const video = videoRef.current;
      if (!video) return;
      setStarted(true);
      setEnded(false);
      setCountdown(null);
      if (video.readyState >= 1) {
        video.currentTime = from;
        readyRef.current = true;
      } else {
        pendingSeek.current = from;
      }
      play();
      showControls();
    },
    [play, showControls],
  );

  const autostarted = useRef(false);
  useEffect(() => {
    if (!autostart || autostarted.current) return;
    autostarted.current = true;
    start(resume.kind === 'resume' ? resume.position : 0);
  }, [autostart, resume, start]);

  const toggle = useCallback(() => {
    const video = videoRef.current;
    if (!video || error) return;
    if (!started) start(positionRef.current || (resume.kind === 'resume' ? resume.position : 0));
    else if (video.paused) play();
    else video.pause();
  }, [error, started, start, play, resume]);

  const seekTo = useCallback(
    (seconds: number) => {
      const video = videoRef.current;
      if (!video || !started || !readyRef.current || !durationRef.current) return;
      video.currentTime = Math.min(durationRef.current, Math.max(0, seconds));
      positionRef.current = video.currentTime;
      setTime(video.currentTime);
      if (video.currentTime < durationRef.current - 1) {
        setEnded(false);
        setCountdown(null);
      }
    },
    [started],
  );

  const toggleFullscreen = useCallback(() => {
    const doc = document as WebkitDocument;
    const stage = stageRef.current as WebkitElement | null;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) void doc.exitFullscreen().catch(() => undefined);
      else doc.webkitExitFullscreen?.();
    } else if (stage?.requestFullscreen) void stage.requestFullscreen().catch(() => undefined);
    else if (stage?.webkitRequestFullscreen) stage.webkitRequestFullscreen();
    // iPhone só permite tela cheia no próprio vídeo.
    else (videoRef.current as WebkitVideo | null)?.webkitEnterFullscreen?.();
  }, [stageRef]);

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement ?? (document as WebkitDocument).webkitFullscreenElement));
    update();
    document.addEventListener('fullscreenchange', update);
    document.addEventListener('webkitfullscreenchange', update);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      document.removeEventListener('webkitfullscreenchange', update);
    };
  }, []);

  const togglePip = useCallback(() => {
    const video = videoRef.current;
    if (!video || !pipSupported) return;
    const action = document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture();
    void action.catch(() => undefined);
  }, [pipSupported]);

  const togglePanel = (name: PanelName) => {
    if (panel === null) panelOpener.current = document.activeElement as HTMLElement | null;
    setPanel(panel === name ? null : name);
  };
  useEffect(() => {
    if (panel !== null || !panelOpener.current) return;
    if (panelOpener.current.isConnected) panelOpener.current.focus();
    panelOpener.current = null;
  }, [panel]);

  const run = (action: PlayerAction) => {
    switch (action.type) {
      case 'toggle':
        return toggle();
      case 'seekBy':
        return seekTo(positionRef.current + action.seconds);
      case 'seekTo':
        return seekTo(durationRef.current * action.ratio);
      case 'volumeBy':
        return updatePrefs({ volume: Math.round(Math.min(1, Math.max(0, prefs.volume + action.delta)) * 100) / 100, muted: false });
      case 'mute':
        return updatePrefs({ muted: !prefs.muted });
      case 'fullscreen':
        return toggleFullscreen();
      case 'pip':
        return togglePip();
      case 'captions': {
        const index = tracks.findIndex((track) => track.id === subtitle);
        return setSubtitle(tracks[index + 1]?.id ?? null);
      }
      case 'help':
        return togglePanel('help');
    }
  };
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // No Tab os controles precisam voltar antes de o navegador escolher o próximo foco.
      if (event.key === 'Tab') flushSync(showControls);
      else showControls();
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape') {
        setPanel(null);
        setCountdown(null);
        setProgressWarning(false);
        return;
      }
      const action = resolveShortcut(event.key, focusKind(event.target));
      if (!action) return;
      event.preventDefault();
      runRef.current(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showControls]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      if (nextEpisode) onNext(nextEpisode);
      return;
    }
    const timer = window.setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, nextEpisode, onNext]);

  const retry = () => {
    pendingSeek.current = positionRef.current || pendingSeek.current;
    readyRef.current = false;
    resumeAfterRetry.current = started;
    if (error && !error.network) setFormatFailures((value) => value + 1);
    setError(null);
    setBuffering(true);
    setAttempt((value) => value + 1);
  };
  const canRetry = Boolean(error && (error.network || formatFailures < MAX_FORMAT_RETRIES));

  const onMediaError = async () => {
    const video = videoRef.current;
    // Limpar o src ao desmontar também dispara "error".
    if (!video?.error || !video.getAttribute('src')) return;
    const code = video.error.code;
    // MediaError: 3 = DECODE, 4 = SRC_NOT_SUPPORTED.
    const format = code === 3 || code === 4;
    let failure = {
      message: format
        ? 'Este navegador não consegue reproduzir o formato do arquivo, e a transcodificação ainda não está disponível.'
        : 'A reprodução foi interrompida por uma falha de rede.',
      network: !format,
    };
    setError(failure);
    const response = await fetch(playback.streamUrl, { method: 'HEAD', credentials: 'include' }).catch(() => null);
    // Sem rede o navegador também reporta "formato não suportado": o teste acima desfaz o engano.
    if (!response) failure = { message: 'Sem conexão com o servidor.', network: true };
    else if (response.status === 401) return client.setQueryData(sessionKey, null);
    else if (!response.ok) failure = { message: 'O arquivo não está disponível no momento.', network: true };
    setError((current) => (current ? failure : current));
  };

  const updateBuffered = () => {
    const video = videoRef.current;
    if (!video) return;
    for (let index = 0; index < video.buffered.length; index += 1) {
      if (video.buffered.start(index) <= video.currentTime && video.currentTime <= video.buffered.end(index)) {
        setBuffered(video.buffered.end(index));
      }
    }
  };

  const visible = controlsVisible || !playing || panel !== null;
  const barHidden = !visible || (narrow && panel !== null);
  const toggleMute = () => updatePrefs({ muted: volume !== 0, volume: prefs.volume || 0.5 });
  const percent = (value: number) => (duration > 0 ? `${Math.min(100, (value / duration) * 100)}%` : '0%');
  const volume = prefs.muted ? 0 : prefs.volume;

  return (
    <div
      className={cn('ui-player absolute inset-0', !visible && 'cursor-none')}
      onPointerMove={showControls}
      onPointerDown={showControls}
    >
      <video
        ref={videoRef}
        playsInline
        preload="metadata"
        className="size-full bg-black object-contain"
        data-cue-size={prefs.cueSize}
        data-cue-color={prefs.cueColor}
        data-cue-background={prefs.cueBackground}
        onPointerDown={(event) => {
          // Guardado antes de o toque revelar os controles.
          hiddenAtTap.current = event.pointerType === 'touch' && !visible;
        }}
        onClick={() => {
          // No toque, o primeiro tap apenas revela os controles.
          if (!hiddenAtTap.current) toggle();
          hiddenAtTap.current = false;
        }}
        onLoadedMetadata={(event) => {
          const video = event.currentTarget;
          if (Number.isFinite(video.duration) && video.duration > 0) {
            durationRef.current = video.duration;
            setDuration(video.duration);
          }
          if (pendingSeek.current > 0) video.currentTime = pendingSeek.current;
          if (started) readyRef.current = true;
          pendingSeek.current = 0;
          video.volume = prefs.volume;
          video.muted = prefs.muted;
          applySubtitle();
          setBuffering(false);
          if (resumeAfterRetry.current) {
            resumeAfterRetry.current = false;
            play();
          }
        }}
        onTimeUpdate={(event) => {
          if (!readyRef.current) return;
          positionRef.current = event.currentTarget.currentTime;
          setTime(event.currentTarget.currentTime);
          updateBuffered();
        }}
        onProgress={updateBuffered}
        onPlay={() => {
          setPlaying(true);
          setStarted(true);
          setEnded(false);
          readyRef.current = videoRef.current!.readyState >= 1;
          showControls();
        }}
        onPlaying={() => {
          readyRef.current = true;
          setBuffering(false);
        }}
        onCanPlay={() => {
          applySubtitle();
          setBuffering(false);
        }}
        onSeeked={() => setBuffering(false)}
        onWaiting={() => setBuffering(true)}
        onStalled={(event) => event.currentTarget.readyState < 3 && setBuffering(true)}
        onPause={() => {
          setPlaying(false);
          if (!videoRef.current?.ended) void persist();
        }}
        onEnded={() => {
          setPlaying(false);
          setEnded(true);
          void persist({ ended: true });
          if (nextEpisode && prefs.autoplayNext) setCountdown(COUNTDOWN_SECONDS);
        }}
        onError={() => void onMediaError()}
      >
        {tracks.map((track) => (
          <track
            key={`${track.id}-${attempt}`}
            data-track-id={track.id}
            kind="subtitles"
            src={track.url!}
            srcLang={track.language ?? 'und'}
            label={subtitleLabel(track)}
          />
        ))}
      </video>

      {buffering && !error && started && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Spinner className="size-12" label="Carregando vídeo" />
        </div>
      )}

      {!started && !error && (
        <div className="ui-player-start absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/55 p-4">
          {resume.kind === 'resume' ? (
            <>
              <Button size="lg" variant="primary" autoFocus onClick={() => start(positionRef.current || resume.position)} icon={<Play aria-hidden className="size-5 fill-current" />}>
                Continuar de {formatClock(positionRef.current || resume.position)}
              </Button>
              <Button size="lg" onClick={() => start(0)} icon={<RotateCcw aria-hidden className="size-5" />}>
                Começar do início
              </Button>
            </>
          ) : (
            <Button size="lg" variant="primary" autoFocus onClick={() => start(positionRef.current)} icon={<Play aria-hidden className="size-5 fill-current" />}>
              Assistir
            </Button>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/90 p-6 text-center">
          <h2 className="text-xl font-bold">Não foi possível reproduzir</h2>
          <p className="max-w-md text-sm text-muted">{error.message}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {canRetry && (
              <Button variant="primary" autoFocus onClick={retry}>
                Tentar novamente
              </Button>
            )}
            <Link to={backTo} className={buttonClass()}>
              Voltar ao detalhe
            </Link>
          </div>
        </div>
      )}

      {ended && !error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/85 p-6 text-center">
          {nextEpisode ? (
            <>
              <p className="text-sm text-muted">Próximo episódio</p>
              <h2 className="text-xl font-bold">
                {episodeCode(nextEpisode.seasonNumber, nextEpisode.number)}
                {nextEpisode.title ? ` · ${nextEpisode.title}` : ''}
              </h2>
              {nextDetails(nextEpisode) && <p className="text-sm text-muted">{nextDetails(nextEpisode)}</p>}
              {countdown !== null && <p aria-hidden>Começa em {countdown}s</p>}
              <p className="sr-only" role="status">
                {countdown !== null ? `O próximo episódio começa em ${COUNTDOWN_SECONDS} segundos.` : 'Reprodução automática parada.'}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="primary" autoFocus onClick={() => onNext(nextEpisode)} icon={<SkipForward aria-hidden className="size-4" />}>
                  Assistir agora
                </Button>
                {countdown !== null && <Button onClick={() => setCountdown(null)}>Cancelar</Button>}
                <Button onClick={() => start(0)}>Assistir novamente</Button>
                <Link to={backTo} className={buttonClass()}>
                  Voltar ao detalhe
                </Link>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-xl font-bold">Concluído</h2>
              <div className="flex flex-wrap justify-center gap-2">
                <Link to={backTo} className={buttonClass('primary')}>
                  Voltar ao detalhe
                </Link>
                <Button onClick={() => start(0)}>Assistir novamente</Button>
              </div>
            </>
          )}
        </div>
      )}

      {progressWarning && (
        <div role="status" className="absolute top-20 left-4 z-20 flex items-center gap-2 rounded-md bg-bg-soft/95 py-1 pl-3 text-xs">
          Não foi possível salvar o progresso.
          <button type="button" className="min-h-10 px-3 underline" onClick={() => setProgressWarning(false)}>
            Ok
          </button>
        </div>
      )}

      <header
        ref={headerRef}
        inert={!visible && !error}
        className={cn(
          'ui-player-top absolute inset-x-0 top-0 z-20 flex items-center gap-3 bg-linear-to-b from-black/85 to-transparent px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-6 transition-opacity sm:px-4',
          !visible && !error && 'pointer-events-none opacity-0',
        )}
      >
        <Link to={backTo} aria-label="Voltar" title="Voltar" className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-white/15">
          <ArrowLeft aria-hidden className="size-6" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-base font-bold">{playback.title}</h1>
          {playback.subtitle && <p className="truncate text-xs text-muted">{playback.subtitle}</p>}
        </div>
      </header>

      {!error && (
        <div
          ref={controlsRef}
          inert={barHidden}
          className={cn(
            'ui-player-bar absolute inset-x-0 bottom-0 z-20 bg-linear-to-t from-black/90 to-transparent px-2 pt-8 pb-[max(0.5rem,env(safe-area-inset-bottom))] transition-opacity sm:px-4',
            barHidden && 'pointer-events-none opacity-0',
            !started && 'hidden',
          )}
        >
          {narrow && (
            <p className="px-2 text-xs tabular-nums">
              {formatClock(time)} / {formatClock(duration)}
            </p>
          )}
          <input
            type="range"
            aria-label="Posição do vídeo"
            aria-valuetext={`${formatClock(time)} de ${formatClock(duration)}`}
            min={0}
            max={duration || 0}
            step={1}
            value={Math.min(time, duration || 0)}
            onChange={(event) => seekTo(Number(event.target.value))}
            className="player-range w-full"
            style={{
              background: `linear-gradient(to right, var(--accent) ${percent(time)}, rgb(255 255 255 / 0.45) ${percent(time)}, rgb(255 255 255 / 0.45) ${percent(Math.max(buffered, time))}, rgb(255 255 255 / 0.18) ${percent(Math.max(buffered, time))})`,
            }}
          />
          <div className="flex flex-wrap items-center gap-x-1">
            <ControlButton label={playing ? 'Pausar' : 'Reproduzir'} onClick={toggle}>
              {playing ? <Pause aria-hidden className="size-6 fill-current" /> : <Play aria-hidden className="size-6 fill-current" />}
            </ControlButton>
            <ControlButton label="Voltar 10 segundos" onClick={() => seekTo(positionRef.current - 10)}>
              <RotateCcw aria-hidden className="size-5" />
            </ControlButton>
            <ControlButton label="Avançar 10 segundos" onClick={() => seekTo(positionRef.current + 10)}>
              <RotateCw aria-hidden className="size-5" />
            </ControlButton>
            {nextEpisode && (
              <ControlButton label="Próximo episódio" onClick={() => onNext(nextEpisode)}>
                <SkipForward aria-hidden className="size-5" />
              </ControlButton>
            )}
            {!narrow && (
              <>
            <ControlButton label={volume === 0 ? 'Ativar som' : 'Mudo'} onClick={toggleMute}>
              {volume === 0 ? <VolumeX aria-hidden className="size-5" /> : <Volume2 aria-hidden className="size-5" />}
            </ControlButton>
            <input
              type="range"
              aria-label="Volume"
              aria-valuetext={`${Math.round(volume * 100)}%`}
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(event) => updatePrefs({ volume: Number(event.target.value), muted: false })}
              className="player-range w-24"
              style={{ background: `linear-gradient(to right, #f4f6ff ${volume * 100}%, rgb(255 255 255 / 0.25) ${volume * 100}%)` }}
            />
            <span className="px-2 text-sm tabular-nums">
              {formatClock(time)} / {formatClock(duration)}
            </span>
              </>
            )}
            <div className="ml-auto flex items-center">
              <ControlButton label="Legendas" expanded={panel === 'captions'} onClick={() => togglePanel('captions')}>
                <Captions aria-hidden className={cn('size-5', subtitle && 'text-[#9dbdff]')} />
              </ControlButton>
              {narrow ? (
                <ControlButton label="Mais opções" expanded={panel === 'more'} onClick={() => togglePanel('more')}>
                  <MoreHorizontal aria-hidden className="size-5" />
                </ControlButton>
              ) : (
                <>
              <ControlButton label="Configurações do player" expanded={panel === 'settings'} onClick={() => togglePanel('settings')}>
                <Settings aria-hidden className="size-5" />
              </ControlButton>
              <ControlButton label="Informações técnicas" expanded={panel === 'info'} onClick={() => togglePanel('info')}>
                <Info aria-hidden className="size-5" />
              </ControlButton>
              <ControlButton label="Atalhos de teclado" expanded={panel === 'help'} onClick={() => togglePanel('help')}>
                <Keyboard aria-hidden className="size-5" />
              </ControlButton>
              {pipSupported && (
                <ControlButton label="Picture-in-Picture" onClick={togglePip}>
                  <PictureInPicture2 aria-hidden className="size-5" />
                </ControlButton>
              )}
                </>
              )}
              {fullscreenSupported && (
                <ControlButton label={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'} onClick={toggleFullscreen}>
                  {fullscreen ? <Minimize aria-hidden className="size-5" /> : <Maximize aria-hidden className="size-5" />}
                </ControlButton>
              )}
            </div>
          </div>
        </div>
      )}

      {panel && !error && (
        <Panel key={panel} title={PANEL_TITLES[panel]} onClose={() => setPanel(null)}>
          {panel === 'more' && (
            <div className="flex flex-col gap-2">
              <Button onClick={toggleMute}>{volume === 0 ? 'Ativar som' : 'Mudo'}</Button>
              <Button onClick={() => setPanel('settings')}>Configurações do player</Button>
              <Button onClick={() => setPanel('info')}>Informações técnicas</Button>
              <Button onClick={() => setPanel('help')}>Atalhos de teclado</Button>
              {pipSupported && <Button onClick={togglePip}>Picture-in-Picture</Button>}
            </div>
          )}
          {panel === 'captions' && (
            <CaptionsPanel tracks={playback.subtitleTracks} active={subtitle} onSelect={setSubtitle} prefs={prefs} onPrefs={updatePrefs} />
          )}
          {panel === 'settings' && (
            <SettingsPanel rate={rate} onRate={setRate} playback={playback} isEpisode={playableType === 'EPISODE'} prefs={prefs} onPrefs={updatePrefs} />
          )}
          {panel === 'info' && <InfoPanel playback={playback} version={version} />}
          {panel === 'help' && <HelpPanel fullscreen={fullscreenSupported} pip={pipSupported} captions={tracks.length > 0} />}
        </Panel>
      )}
    </div>
  );
}
