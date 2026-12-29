/** Quais "filmes" soltos são episódios de uma série. Nomes sintéticos. */
import { describe, expect, it } from 'vitest';
import { looseEpisode, type LooseSource, type SeriesNames } from '../src/media/loose-episodes';

const series: SeriesNames = { titles: ['Ben 10'], year: 2005, episodes: new Set(['1:2']) };

const item = (relativePath: string, extra: Partial<LooseSource> = {}): LooseSource => ({
  id: 'i',
  title: 'Título do cartão',
  files: [{ relativePath, originalFilename: null }],
  ...extra,
});

describe('episódio solto', () => {
  it('reconhece temporada e episódio no nome do arquivo', () => {
    expect(looseEpisode(series, item('videos/Ben 10 1x05.mp4'))).toEqual({
      itemId: 'i',
      title: 'Título do cartão',
      fileName: 'Ben 10 1x05.mp4',
      season: 1,
      episode: 5,
      absolute: false,
      exists: false,
    });
  });

  it('avisa quando o episódio já existe', () => {
    expect(looseEpisode(series, item('Ben 10 S01E02.mkv'))).toMatchObject({ exists: true });
  });

  it('usa as pastas da série e da temporada', () => {
    expect(looseEpisode(series, item('videos/Ben 10/Temporada 2/07.mp4'))).toMatchObject({ season: 2, episode: 7 });
  });

  it('numeração sem temporada é marcada para conferência', () => {
    expect(looseEpisode(series, item('Ben 10 - 14.mp4'))).toMatchObject({ season: 1, episode: 14, absolute: true });
  });

  it('usa o nome original quando o arquivo foi renomeado no envio', () => {
    const renamed = item('x/abc.mp4', {
      files: [{ relativePath: 'x/abc.mp4', originalFilename: 'Ben 10 S03E01.mp4' }],
    });
    expect(looseEpisode(series, renamed)).toMatchObject({ season: 3, episode: 1, fileName: 'Ben 10 S03E01.mp4' });
  });

  it.each([
    ['de outra série', 'Ben 10 Alien Force S01E01.mp4'],
    ['de um remake com outro ano', 'Ben 10 (2016) S01E01.mp4'],
    ['sem número de episódio', 'Ben 10 O Filme.mp4'],
    ['só com o número, sem o nome da série', 'videos/05.mp4'],
  ])('ignora arquivo %s', (_label, path) => {
    expect(looseEpisode(series, item(path))).toBeNull();
  });

  it('item sem arquivo não entra', () => {
    expect(looseEpisode(series, item('x', { files: [] }))).toBeNull();
  });
});
