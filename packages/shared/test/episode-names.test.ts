/** Nomes que deixavam episódios de fora da série (soltos como filme ou parados na Caixa de entrada). */
import { describe, expect, it } from 'vitest';
import { parseMediaName } from '../src/media-name';

describe('nomes de episódios', () => {
  it.each([
    ['Ben 10 T01E05.mp4', 'Ben 10', null, 1, 5],
    ['Ben 10 - S01 - E08.mp4', 'Ben 10', null, 1, 8],
    ['Ben.10.S01.E09.mkv', 'Ben 10', null, 1, 9],
    ['Ben 10 S1 Ep9.mp4', 'Ben 10', null, 1, 9],
    ['Ben 10 (2005) 1ª Temporada Episódio 10.mp4', 'Ben 10', 2005, 1, 10],
    ['Ben 10 Temporada 2 Ep 03.mp4', 'Ben 10', null, 2, 3],
    ['Ben 10 (2005) - 1ª Temporada/01 - E assim começou.mp4', 'Ben 10', 2005, 1, 1],
    ['Ben 10 (2005) 1ª Temporada/Ben 10 - 02.mp4', 'Ben 10', 2005, 1, 2],
    ['Ben 10 (2005) Season 3/03.mp4', 'Ben 10', 2005, 3, 3],
    ['Ben 10 (2005)/Temporada 1/Ben 10 - 05 - Permanent Retirement.mp4', 'Ben 10', 2005, 1, 5],
    ['Ben 10 (2005)/Temporada 1/Ben 10 05.mp4', 'Ben 10', 2005, 1, 5],
    ['Ben 10 (2005)/Season 01/Ben 10 E02.mp4', 'Ben 10', 2005, 1, 2],
    ['Ben 10 (2005)/Temporada 1/Ben.10.(2005).-.07.mp4', 'Ben 10', 2005, 1, 7],
    ['Ben 10 (2005)/Temporada 1/Ben 10 1x6.mp4', 'Ben 10', 2005, 1, 6],
  ])('%s', (input, title, year, season, episode) => {
    expect(parseMediaName(input)).toMatchObject({ kind: 'episode', title, year, season, episode });
  });

  /** O que se parece com número, mas não é marcação de episódio. */
  it.each([
    ['Toyota 4x4.mp4'],
    ['Rocky 4.mp4'],
    ['Se7en (1995).mkv'],
    ['Ocean\'s 11 (2001).mkv'],
    ['Filmes/Temporada de Caça (2019).mkv'],
    ['Temporada 1/Ben 10.mp4'],
    ['T2 Trainspotting (2017).mkv'],
    ['Apollo 13.mp4'],
  ])('não vira episódio: %s', (input) => {
    expect(parseMediaName(input).kind).not.toBe('episode');
  });

  it('pasta de temporada não inventa número para um filme com número no título', () => {
    expect(parseMediaName('Show/Temporada 1/Apollo 13.mp4').kind).not.toBe('episode');
  });
});
