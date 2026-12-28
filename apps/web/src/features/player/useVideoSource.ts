import { useEffect, type RefObject } from 'react';

const MAX_NETWORK_RECOVERIES = 3;

/** Liga o arquivo (reprodução direta) ou a playlist HLS ao elemento de vídeo. */
export function useVideoSource(
  videoRef: RefObject<HTMLVideoElement | null>,
  url: string,
  isHls: boolean,
  attempt: number,
  onFatal: (message: string) => void,
) {
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let destroy: (() => void) | undefined;

    const direct = () => {
      video.src = url;
      video.load();
    };

    if (!isHls) {
      direct();
    } else {
      // Carregado sob demanda: reprodução direta não paga pelo hls.js.
      void import('hls.js').then(({ default: Hls }) => {
        if (cancelled) return;
        if (!Hls.isSupported()) {
          if (video.canPlayType('application/vnd.apple.mpegurl')) direct();
          else onFatal('Este navegador não reproduz HLS.');
          return;
        }
        const hls = new Hls();
        let network = 0;
        let mediaRecovered = false;
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && network < MAX_NETWORK_RECOVERIES) {
            network += 1;
            hls.startLoad();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
            mediaRecovered = true;
            hls.recoverMediaError();
          } else {
            onFatal('A transmissão falhou e não pôde ser recuperada.');
          }
        });
        hls.loadSource(url);
        hls.attachMedia(video);
        destroy = () => hls.destroy();
      }, () => onFatal('Não foi possível carregar o componente de reprodução HLS.'));
    }

    return () => {
      cancelled = true;
      destroy?.();
      video.removeAttribute('src');
      video.load();
    };
    // `attempt` força a recarga em "Tentar novamente".
  }, [videoRef, url, isHls, attempt, onFatal]);
}
