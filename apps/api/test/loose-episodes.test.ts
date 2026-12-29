/** Quais "filmes" soltos são, sem ambiguidade, um episódio de uma série. Nomes sintéticos. */
import { describe, expect, it } from 'vitest';
import { looseEpisode, type LooseSource, type SeriesNames } from '../src/media/loose-episodes';

const series: SeriesNames = { titles: ['Ben 10'], year: 2005, episodes: new Set(['1:2']) };

type File = LooseSource['versions'][number]['files'][number];
const file = (relativePath: string, originalFilename: string | null = null, extra: Partial<File> = {}): File => ({
  relativePath,
  originalFilename,
  availability: 'AVAILABLE',
  ...extra,
});
/** Cada argumento é uma versão, com os seus arquivos. */
const item = (...versions: File[][]): LooseSource => ({
  id: 'i',
  title: 'Título do cartão',
  versions: versions.map((files) => ({ files })),
});
const single = (relativePath: string, originalFilename: string | null = null) =>
  item([file(relativePath, originalFilename)]);

describe('episódio solto', () => {
  it('reconhece temporada e episódio no nome do arquivo', () => {
    expect(looseEpisode(series, single('videos/Ben 10 1x05.mp4'))).toEqual({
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
    expect(looseEpisode(series, single('Ben 10 S01E02.mkv'))).toMatchObject({ exists: true });
  });

  it('usa as pastas da série e da temporada', () => {
    expect(looseEpisode(series, single('videos/Ben 10/Temporada 2/07.mp4'))).toMatchObject({ season: 2, episode: 7 });
  });

  it('numeração sem temporada é marcada para conferência', () => {
    expect(looseEpisode(series, single('Ben 10 - 14.mp4'))).toMatchObject({ season: 1, episode: 14, absolute: true });
  });

  it.each([
    ['o nome original quando a pasta organizada não diz nada', 'Ben 10 Extra/Ben 10 Extra - 1080p.mp4'],
    ['o nome original igual ao da pasta organizada', 'Ben 10 S03E01/Ben 10 S03E01 - 360p.mp4'],
  ])('aceita %s', (_label, relativePath) => {
    expect(looseEpisode(series, single(relativePath, 'Ben 10 S03E01.mp4'))).toMatchObject({
      season: 3,
      episode: 1,
      fileName: 'Ben 10 S03E01.mp4',
    });
  });

  it('aceita versões e arquivos que concordam, e pede conferência se algum não diz a temporada', () => {
    const both = item(
      [file('a/Ben 10 S01E05 720p.mp4'), file('b/Ben 10 1x05.mkv')],
      [file('c/Ben 10 (2005) - 05.mp4')],
    );
    expect(looseEpisode(series, both)).toMatchObject({ season: 1, episode: 5, absolute: true });
  });

  it.each([
    ['de outra série', 'Ben 10 Alien Force S01E01.mp4'],
    ['de um remake com outro ano', 'Ben 10 (2016) S01E01.mp4'],
    ['sem número de episódio', 'Ben 10 O Filme.mp4'],
    ['só com o número, sem o nome da série', 'videos/05.mp4'],
    ['com dois episódios no mesmo arquivo', 'Ben 10 S01E05-E06.mp4'],
  ])('ignora arquivo %s', (_label, path) => {
    expect(looseEpisode(series, single(path))).toBeNull();
  });

  it.each([
    ['outro número', 'Ben 10 S01E06.mp4'],
    ['outra temporada', 'Ben 10 S02E05.mp4'],
    ['outra série', 'Outra Série S01E05.mp4'],
    ['outro ano', 'Ben 10 (2016) S01E05.mp4'],
    ['um nome não reconhecido', 'Ben 10 O Filme.mp4'],
    ['um filme de outro ano', 'Ben 10 O Filme (2007).mp4'],
  ])('rejeita o item inteiro se outra versão ou arquivo for %s', (_label, other) => {
    const good = file('Ben 10 S01E05.mp4');
    expect(looseEpisode(series, item([good], [file(other)]))).toBeNull();
    expect(looseEpisode(series, item([file(other)], [good]))).toBeNull();
    expect(looseEpisode(series, item([good, file(other)]))).toBeNull();
  });

  it.each([
    ['o caminho diz outro episódio', 'Ben 10 S01E06.mp4'],
    ['o caminho diz outra série', 'Outra Série S01E05.mp4'],
    ['o caminho tem outro ano', 'Filmes/Ben 10 Extra (2007).mp4'],
    ['o caminho sem série diz outro número', 'Temporada 1/06.mp4'],
  ])('rejeita quando %s que o nome original', (_label, relativePath) => {
    expect(looseEpisode(series, single(relativePath, 'Ben 10 S01E05.mp4'))).toBeNull();
  });

  it('sem ano na série, os anos dos arquivos precisam concordar', () => {
    const unknown = { ...series, year: null };
    const versions = item([file('Ben 10 (2005) S01E05.mp4')], [file('Ben 10 (2016) S01E05.mp4')]);
    expect(looseEpisode(unknown, versions)).toBeNull();
  });

  it('exige arquivo disponível em cada versão', () => {
    const good = file('Ben 10 S01E05.mp4');
    const gone = file('Ben 10 S01E05 copia.mp4', 'Ben 10 S01E05.mp4', { availability: 'UNAVAILABLE' });
    expect(looseEpisode(series, item([good], []))).toBeNull();
    expect(looseEpisode(series, item([good], [gone]))).toBeNull();
    expect(looseEpisode(series, item([good, gone]))).not.toBeNull();
    expect(looseEpisode(series, item())).toBeNull();
  });
});
