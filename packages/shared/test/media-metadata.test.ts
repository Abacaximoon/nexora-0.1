/** Metadados extraídos do nome para a identificação automática. */
import { describe, expect, it } from 'vitest';
import { parseMediaName, type ParsedMediaName } from '../src/media-name';

type Case = [string, Partial<ParsedMediaName>];

const check = (input: string, expected: Partial<ParsedMediaName>) => {
  const parsed = parseMediaName(input);
  expect(parsed).toMatchObject(expected);
  expect(parsed.original).toBe(input);
};

describe('casos de referência', () => {
  it.each<Case>([
    ['Interestelar (2014).mkv', { kind: 'movie', title: 'Interestelar', year: 2014, animeHint: false }],
    [
      'Breaking.Bad.S02E05.1080p.mkv',
      { kind: 'episode', title: 'Breaking Bad', season: 2, episode: 5, resolution: '1080p', animeHint: false },
    ],
    ['The Last of Us - 1x03.mp4', { kind: 'episode', title: 'The Last of Us', season: 1, episode: 3 }],
    [
      'Naruto Shippuden - 152.mkv',
      { kind: 'episode', title: 'Naruto Shippuden', absoluteEpisode: 152, animeHint: true },
    ],
    [
      'One Piece - 1100 [1080p].mkv',
      { kind: 'episode', title: 'One Piece', absoluteEpisode: 1100, resolution: '1080p', animeHint: true },
    ],
    [
      'Attack on Titan - S04E12.mkv',
      { kind: 'episode', title: 'Attack on Titan', season: 4, episode: 12, animeHint: false },
    ],
    [
      '[SubsPlease] Sousou no Frieren - 12 (1080p) [A1B2C3D4].mkv',
      {
        kind: 'episode',
        title: 'Sousou no Frieren',
        absoluteEpisode: 12,
        resolution: '1080p',
        releaseGroup: 'SubsPlease',
        animeHint: true,
      },
    ],
    // "Parte Dois" não é `part`; "-DUAL" no fim é informação de áudio, não grupo.
    [
      'Duna.Parte.Dois.2024.2160p.WEB-DL.DDP5.1.H.265-DUAL.mkv',
      {
        kind: 'movie',
        title: 'Duna Parte Dois',
        year: 2024,
        resolution: '2160p',
        source: 'WEB-DL',
        videoCodec: 'HEVC',
        audio: ['EAC3', 'Dual Áudio'],
        releaseGroup: null,
        part: null,
      },
    ],
    [
      'Meu.Filme.2021.1080p.BluRay.x264-SPARKS.mkv',
      {
        kind: 'movie',
        title: 'Meu Filme',
        year: 2021,
        resolution: '1080p',
        source: 'BluRay',
        videoCodec: 'x264',
        releaseGroup: 'SPARKS',
      },
    ],
    ['Show - S00E02.mkv', { kind: 'episode', title: 'Show', season: 0, episode: 2, special: 'SPECIAL' }],
    // Sem número: não vira episódio.
    ['Mob Psycho 100 - OVA.mkv', { kind: 'unknown', title: 'Mob Psycho 100', special: 'OVA', animeHint: true }],
    // Com número e sem temporada: temporada 0.
    [
      'Show OVA 02.mkv',
      { kind: 'episode', title: 'Show', season: 0, episode: 2, absoluteEpisode: null, special: 'OVA' },
    ],
    [
      'Filme Dublado 2019 720p.mp4',
      { kind: 'movie', title: 'Filme', year: 2019, resolution: '720p', audio: ['Dublado'] },
    ],
  ])('%s', check);
});

describe('marcas técnicas', () => {
  it.each<Case>([
    ['Filme 2020 4K Blu Ray AV1.mkv', { resolution: '2160p', source: 'BluRay', videoCodec: 'AV1' }],
    ['Filme.2020.UHD.BDRip.XviD.mkv', { resolution: '2160p', source: 'BDRip', videoCodec: 'XviD' }],
    ['Filme.2020.WEB.DL.H.264.mkv', { source: 'WEB-DL', videoCodec: 'AVC', releaseGroup: null }],
    ['Filme.2020.HD-TV.VP9.mkv', { source: 'HDTV', videoCodec: 'VP9', releaseGroup: null }],
    ['Filme.2020.BluRay.REMUX.DTS-HD.MA.5.1.mkv', { source: 'REMUX', audio: ['DTS-HD'] }],
    ['Filme.2020.1080p.DTS.AAC.AAC.mkv', { audio: ['AAC', 'DTS'] }],
    ['Filme 2020 5.1 7.1.mkv', { audio: [] }],
    ['Filme (2020) Dual Áudio Legendado.mkv', { title: 'Filme', audio: ['Dual Áudio', 'Legendado'] }],
    ['Filme.2020.1080p.WEB-DL.mkv', { releaseGroup: null }],
    ['[PT-BR] [1080p] [AnimeFLV] Show - 05.mkv', { title: 'Show', releaseGroup: 'AnimeFLV' }],
    ['[Dual Áudio] Filme (2020).mkv', { releaseGroup: null, audio: ['Dual Áudio'] }],
    ['Homem-Aranha.mkv', { releaseGroup: null, title: 'Homem-Aranha' }],
    ['Filme.2003.Extended.1080p.mkv', { title: 'Filme', edition: 'Extended' }],
    ['Filme Directors Cut 1080p.mkv', { title: 'Filme', edition: "Director's Cut" }],
    ['Filme - Final Cut.mkv', { title: 'Filme', edition: 'Final Cut' }],
    ['Filme.2014.IMAX.mkv', { edition: 'IMAX' }],
    ['Filme Part 2 (2020).mkv', { title: 'Filme Part 2', part: 2 }],
    ['Show - 03 - Recap.mkv', { special: 'RECAP' }],
    ['Show - OVA - 02 [1080p].mkv', { title: 'Show', season: 0, episode: 2, special: 'OVA' }],
    ['Show - 02 OVA.mkv', { title: 'Show', season: 0, episode: 2, special: 'OVA' }],
  ])('%s', check);
});

describe('palavras do título não viram marcas', () => {
  it.each<Case>([
    ['Video 1920x1080.mp4', { kind: 'unknown', resolution: null }],
    ['Special Forces (2003).mkv', { title: 'Special Forces', special: null }],
    ["Mr. Holland's Opus (1995).mkv", { title: "Mr Holland's Opus", audio: [] }],
    ['The Final Cut (2004).mkv', { title: 'The Final Cut', edition: null }],
    ['The Special.mkv', { title: 'The Special', special: null }],
    ['Ona.mkv', { title: 'Ona', special: null }],
    ['Show - S01E01 - The Final Cut.mkv', { edition: null }],
    ['Interestelar (2014).mkv', { releaseGroup: null, audio: [], edition: null, special: null, part: null }],
  ])('%s', check);
});
