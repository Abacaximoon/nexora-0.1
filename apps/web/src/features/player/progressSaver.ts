import { COMPLETION_RATIO } from '@/features/media/logic';
import type { PlayableType } from '@/lib/types';

export interface ProgressBody {
  playableType: PlayableType;
  playableId: string;
  positionSeconds: number;
  durationSeconds: number;
  completed: boolean;
}

/**
 * Salva o progresso em uma única cadeia, sem chamadas concorrentes nem repetidas: enquanto uma está em
 * curso, só a mais recente espera a vez. Assim um PUT antigo nunca chega depois de um novo.
 */
export function createProgressSaver(
  target: { playableType: PlayableType; playableId: string },
  send: (body: ProgressBody) => Promise<unknown>,
  onError: (error: unknown) => void,
) {
  let lastKey = '';
  let queued: ProgressBody | null = null;
  let running: Promise<void> | null = null;

  const post = (body: ProgressBody) =>
    send(body).then(
      () => undefined,
      (error: unknown) => {
        lastKey = '';
        onError(error);
      },
    );

  const drain = async (first: ProgressBody) => {
    let body: ProgressBody | null = first;
    while (body) {
      await post(body);
      body = queued;
      queued = null;
    }
    running = null;
  };

  return function save(position: number, duration: number, { ended = false }: { ended?: boolean } = {}): Promise<void> {
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) return running ?? Promise.resolve();
    const positionSeconds = ended ? duration : Math.min(Math.max(position, 0), duration);
    // Menos de 1s não deve apagar o ponto salvo anteriormente.
    if (positionSeconds < 1) return running ?? Promise.resolve();
    const completed = ended || positionSeconds / duration >= COMPLETION_RATIO;
    const key = `${Math.floor(positionSeconds)}:${completed}`;
    if (key === lastKey) return running ?? Promise.resolve();
    lastKey = key;
    const body: ProgressBody = { ...target, positionSeconds, durationSeconds: duration, completed };
    if (running) {
      queued = body;
      return running;
    }
    running = drain(body);
    return running;
  };
}
