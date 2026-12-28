import { describe, expect, it } from 'vitest';
import { formatClock } from '@/lib/format';
import type { Episode, Season } from '@/lib/types';
import { changedFields, findContinueEpisode, findNextEpisode, getResumeDecision, parseGenres, watchLink } from './logic';

function episode(id: string, seasonNumber: number, number: number, extra: Partial<Episode> = {}): Episode {
  return {
    id,
    seasonNumber,
    number,
    absoluteNumber: null,
    title: null,
    overview: null,
    airDate: null,
    runtimeMinutes: null,
    stillUrl: null,
    availability: 'AVAILABLE',
    progress: null,
    ...extra,
  };
}

const season = (number: number, episodes: Episode[]): Season => ({
  id: `s${number}`,
  number,
  title: null,
  overview: null,
  episodeCount: episodes.length,
  episodes,
});

const done = { positionSeconds: 100, durationSeconds: 100, percentage: 100, completed: true };

describe('formatClock', () => {
  it('formata com e sem horas', () => {
    expect(formatClock(65.9)).toBe('1:05');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(Number.NaN)).toBe('0:00');
  });
});

describe('getResumeDecision', () => {
  const resume = (positionSeconds: number, completed = false) => ({ positionSeconds, percentage: 0, completed });

  it('retoma entre 1% e 95%', () => {
    expect(getResumeDecision(resume(50), 100)).toEqual({ kind: 'resume', position: 50 });
    expect(getResumeDecision(resume(1), 100)).toEqual({ kind: 'resume', position: 1 });
  });

  it('começa do início fora do intervalo ou se concluído', () => {
    for (const value of [null, resume(0.5), resume(95), resume(50, true)]) {
      expect(getResumeDecision(value, 100)).toEqual({ kind: 'start' });
    }
  });
});

describe('episódios', () => {
  const seasons = [
    season(0, [episode('sp', 0, 1)]),
    season(1, [episode('a', 1, 1, { progress: done }), episode('b', 1, 2, { availability: 'UNAVAILABLE' })]),
    season(2, [episode('c', 2, 1)]),
  ];

  it('pula indisponíveis e passa à próxima temporada', () => {
    expect(findNextEpisode(seasons, 'a')?.id).toBe('c');
    expect(findNextEpisode(seasons, 'c')).toBeNull();
    expect(findNextEpisode(seasons, 'sp')).toBeNull();
  });

  it('sugere o primeiro não concluído, ignorando especiais no começo', () => {
    expect(findContinueEpisode(seasons)?.id).toBe('c');
    expect(findContinueEpisode([season(1, [episode('x', 1, 1)])])?.id).toBe('x');
  });
});

describe('utilidades de mídia', () => {
  it('monta o destino de reprodução por tipo', () => {
    expect(watchLink({ id: 'e1', type: 'EPISODE', episodeId: 'e1', mediaItemId: 's1' })).toBe('/watch/episode/e1');
    expect(watchLink({ id: 'm1', type: 'MOVIE' })).toBe('/watch/media/m1');
    expect(watchLink({ id: 's1', type: 'SERIES' })).toBe('/media/s1');
  });

  it('envia somente o que mudou', () => {
    expect(changedFields({ title: 'A', genres: ['x'] }, { title: 'A', genres: ['x', 'y'] })).toEqual({ genres: ['x', 'y'] });
    expect(parseGenres(' Drama, ,Ação, Drama ')).toEqual(['Drama', 'Ação']);
  });
});
