export const COMPLETION_RATIO = 0.95;
const TOLERANCE_SECONDS = 5;

export interface ProgressState {
  positionSeconds: number;
  durationSeconds: number;
  percentage: number;
  completed: boolean;
}

export function percentageOf(position: number, duration: number, completed: boolean): number {
  if (completed) return 100;
  return duration > 0 ? Math.min(100, Math.max(0, Math.round((position / duration) * 100))) : 0;
}

/** Retorna null para valores inválidos. A duração medida no servidor, se houver, prevalece. */
export function computeProgress(input: {
  positionSeconds: number;
  durationSeconds: number;
  completed?: boolean;
  serverDurationSeconds?: number | null;
}): ProgressState | null {
  const { positionSeconds, durationSeconds, serverDurationSeconds } = input;
  if (!Number.isFinite(positionSeconds) || !Number.isFinite(durationSeconds)) return null;
  const duration = serverDurationSeconds && serverDurationSeconds > 0 ? serverDurationSeconds : durationSeconds;
  if (duration <= 0 || duration > 10 * 86_400) return null;
  if (positionSeconds < 0 || positionSeconds > duration + TOLERANCE_SECONDS) return null;
  const position = Math.min(positionSeconds, duration);
  const completed = input.completed === true || position / duration >= COMPLETION_RATIO;
  return {
    positionSeconds: position,
    durationSeconds: duration,
    percentage: percentageOf(position, duration, completed),
    completed,
  };
}
