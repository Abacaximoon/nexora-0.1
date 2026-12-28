import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { PlayableService } from '../src/media/playable.service';

// Dados sintéticos; a ordenação real é verificada em scripts/integration.mjs.
const version = {
  isPreferred: true,
  durationSeconds: 20,
  files: [{ id: 'f', availability: 'AVAILABLE', relativePath: 'x.mp4', container: 'mp4' }],
  audioTracks: [],
  subtitleTracks: [],
  chapters: [],
};
const current = {
  number: 2,
  title: null,
  versions: [version],
  season: { number: 1, seriesId: 's', series: { mediaItem: { title: 'Série' } } },
};
const user = { id: 'u', role: { id: 'r', name: 'Administrator' }, permissions: [] } as never;

const service = (next: unknown) => {
  const findFirst = vi.fn().mockResolvedValueOnce(current).mockResolvedValueOnce(next);
  const progress = vi.fn().mockResolvedValue(null);
  const prisma = { episode: { findFirst }, playbackProgress: { findUnique: progress } };
  return { findFirst, playable: new PlayableService(prisma as never) };
};

describe('próximo episódio no playback', () => {
  it('resume o próximo disponível', async () => {
    const next = { id: 'n', title: 'Dois', number: 1, runtimeMinutes: 42, season: { number: 2 }, versions: [version] };
    const { playable, findFirst } = service(next);
    const result = await playable.playback('EPISODE', 'e', user);
    expect(result.nextEpisode).toEqual({
      id: 'n',
      title: 'Dois',
      seasonNumber: 2,
      number: 1,
      durationSeconds: 20,
      runtimeMinutes: 42,
      progress: null,
    });
    expect(findFirst.mock.calls[1]![0].where.season).toEqual({ seriesId: 's', number: { not: 0 } });
  });

  it('devolve null no último episódio', async () => {
    const { playable } = service(null);
    await expect(playable.playback('EPISODE', 'e', user)).resolves.toMatchObject({ nextEpisode: null });
  });
});
