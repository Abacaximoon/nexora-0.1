import { describe, expect, it } from 'vitest';
import { identifyForImport } from '../src';

describe('identificação para importação automática', () => {
  it.each([
    ['Filme (2025).mkv', 'MOVIE', { kind: 'movie', title: 'Filme', year: 2025 }],
    ['Serie.S01E03.mkv', 'SERIES', { kind: 'episode', title: 'Serie', season: 1, episode: 3 }],
    ['Serie - 1x03.mkv', 'MIXED', { kind: 'episode', title: 'Serie', season: 1, episode: 3 }],
    ['Serie/Temporada 01/Episodio 03.mkv', 'SERIES', { kind: 'episode', title: 'Serie', season: 1, episode: 3 }],
    ['Anime - 125.mkv', 'ANIME', { kind: 'episode', title: 'Anime', season: 1, episode: 125 }],
  ] as const)('reconhece %s', (name, type, expected) => {
    expect(identifyForImport(name, type)).toMatchObject(expected);
  });

  it('usa o nome completo para vídeo pessoal e nunca agrupa por título', () => {
    expect(identifyForImport('Viagem 2019 - parte 2.mp4', 'PERSONAL')).toEqual({
      kind: 'movie',
      mediaType: 'PERSONAL',
      title: 'Viagem 2019 - parte 2',
      year: null,
      merge: 'never',
    });
  });

  it('sem padrão confiável, cai no nome limpo para qualquer tipo', () => {
    expect(identifyForImport('video_qualquer.mp4', 'SERIES')).toMatchObject({
      kind: 'movie',
      title: 'video qualquer',
      merge: 'never',
    });
    expect(identifyForImport('Temporada 01/Episodio 03.mkv', 'SERIES')).toMatchObject({
      kind: 'movie',
      title: 'Temporada 01 - Episodio 03',
      merge: 'never',
    });
    expect(identifyForImport('Show.S01E01.mkv', 'MOVIE')).toMatchObject({ kind: 'movie', title: 'Show S01E01' });
    expect(identifyForImport('[x].mp4', 'CUSTOM')).toMatchObject({ title: 'Vídeo sem título', mediaType: 'OTHER' });
  });

  it('documentário sem ano só agrupa versões de mesma duração', () => {
    expect(identifyForImport('Oceanos.mkv', 'DOCUMENTARY')).toMatchObject({
      mediaType: 'DOCUMENTARY',
      title: 'Oceanos',
      merge: 'duration',
    });
  });
});
