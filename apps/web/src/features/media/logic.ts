import type { Episode, MediaCardData, Season } from '@/lib/types';

/** Mesmo limite de conclusão do backend. */
export const COMPLETION_RATIO = 0.95;
const RESUME_MIN_RATIO = 0.01;

export type ResumeDecision = { kind: 'start' } | { kind: 'resume'; position: number };

export function getResumeDecision(
  resume: { positionSeconds: number; percentage: number; completed: boolean } | null | undefined,
  durationSeconds?: number | null,
): ResumeDecision {
  if (!resume || resume.completed || resume.positionSeconds <= 0) return { kind: 'start' };
  const ratio = durationSeconds && durationSeconds > 0 ? resume.positionSeconds / durationSeconds : resume.percentage / 100;
  return ratio >= RESUME_MIN_RATIO && ratio < COMPLETION_RATIO
    ? { kind: 'resume', position: resume.positionSeconds }
    : { kind: 'start' };
}

/** Temporadas regulares em ordem; especiais (0) ao final. */
export function orderSeasons(seasons: Season[]): Season[] {
  const rank = (season: Season) => (season.number === 0 ? Number.MAX_SAFE_INTEGER : season.number);
  return [...seasons].sort((a, b) => rank(a) - rank(b));
}

function orderedEpisodes(seasons: Season[]): Episode[] {
  return orderSeasons(seasons).flatMap((season) => [...season.episodes].sort((a, b) => a.number - b.number));
}

const available = (episode: Episode) => episode.availability === 'AVAILABLE';

/** Próximo disponível depois do atual. Especiais não continuam episódios regulares. */
export function findNextEpisode(seasons: Season[], currentId: string): Episode | null {
  const episodes = orderedEpisodes(seasons);
  const index = episodes.findIndex((episode) => episode.id === currentId);
  if (index < 0) return null;
  const special = episodes[index]!.seasonNumber === 0;
  return (
    episodes.slice(index + 1).find((episode) => available(episode) && (episode.seasonNumber === 0) === special) ?? null
  );
}

/** Episódio sugerido no topo do detalhe da série. */
export function findContinueEpisode(seasons: Season[]): Episode | null {
  const episodes = orderedEpisodes(seasons);
  const pending = (episode: Episode) => available(episode) && !episode.progress?.completed;
  let last = -1;
  episodes.forEach((episode, index) => {
    if (episode.progress && episode.seasonNumber !== 0) last = index;
  });
  return (
    episodes.slice(Math.max(last, 0)).find(pending) ?? episodes.find(pending) ?? episodes.find(available) ?? null
  );
}

export const episodeCode = (season: number, episode: number) =>
  `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;

/** Obra (filme ou série) do card. */
export const detailLink = (card: Pick<MediaCardData, 'id' | 'mediaItemId'>) => `/media/${card.mediaItemId ?? card.id}`;

export const watchEpisodeLink = (id: string) => `/watch/episode/${id}`;

/** Destino de "assistir": séries vão ao detalhe para escolher o episódio. */
export function watchLink(card: Pick<MediaCardData, 'id' | 'type' | 'episodeId' | 'mediaItemId'>): string {
  if (card.type === 'EPISODE') return watchEpisodeLink(card.episodeId ?? card.id);
  if (card.type === 'SERIES') return detailLink(card);
  return `/watch/media/${card.mediaItemId ?? card.id}`;
}

/** Apenas os campos alterados: o backend trava contra identificação automática tudo o que recebe. */
export function changedFields<T extends object>(original: T, next: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (JSON.stringify(original[key]) !== JSON.stringify(next[key])) result[key] = next[key];
  }
  return result;
}

export const parseGenres = (value: string) =>
  [...new Set(value.split(',').map((genre) => genre.trim()).filter(Boolean))];

const LANGUAGES = new Intl.DisplayNames(['pt-BR'], { type: 'language' });

export function languageName(code: string | null): string {
  if (!code) return 'Idioma não informado';
  try {
    return LANGUAGES.of(code) ?? code;
  } catch {
    return code;
  }
}
