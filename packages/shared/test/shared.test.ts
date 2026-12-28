import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROLES,
  PERMISSION_CODES,
  normalizeSearchText,
  parseMediaName,
  passwordProblem,
  slugify,
} from '../src';

describe('texto', () => {
  it('normaliza acentos, caixa e espaços', () => {
    expect(normalizeSearchText('  A  Viagem de\tCHIHIRO — Ação  ')).toBe('a viagem de chihiro — acao');
  });

  it('gera slug e preserva alfabetos não latinos', () => {
    expect(slugify('Filmes & Séries!')).toBe('filmes-series');
    expect(slugify('  ---  ')).toBe('');
    expect(slugify('アニメ 2')).not.toBe('');
  });
});

describe('parser de nomes', () => {
  it.each([
    ['Interestelar (2014).mkv', { kind: 'movie', title: 'Interestelar', year: 2014 }],
    ['The.Matrix.1999.1080p.BluRay.x264.mkv', { kind: 'movie', title: 'The Matrix', year: 1999 }],
    ['Blade Runner 2049 (2017).mp4', { kind: 'movie', title: 'Blade Runner 2049', year: 2017 }],
    ['2001 A Space Odyssey 1968.mkv', { kind: 'movie', title: '2001 A Space Odyssey', year: 1968 }],
    ['Dark.S02E05.720p.mkv', { kind: 'episode', title: 'Dark', season: 2, episode: 5 }],
    ['Dark 2x05.mkv', { kind: 'episode', title: 'Dark', season: 2, episode: 5 }],
    ['Anime - 125.mkv', { kind: 'episode', title: 'Anime', absoluteEpisode: 125, season: null }],
    ['[Grupo] Anime - 125 [1080p].mkv', { kind: 'episode', title: 'Anime', absoluteEpisode: 125 }],
    ['Série/Temporada 03/Episodio 07.mkv', { kind: 'episode', title: 'Série', season: 3, episode: 7 }],
    ['Temporada 03/Episódio 07.mkv', { kind: 'episode', title: '', season: 3, episode: 7 }],
    ['Show/Season 1/03 - Piloto.mkv', { kind: 'episode', title: 'Show', season: 1, episode: 3 }],
    ['Video 1920x1080.mp4', { kind: 'unknown', season: null, episode: null }],
    ['Filme (2025)', { kind: 'movie', title: 'Filme', year: 2025 }],
    ['Serie - 1x03.mkv', { kind: 'episode', title: 'Serie', season: 1, episode: 3 }],
    ['Show/Temporada 1/E03.mkv', { kind: 'episode', title: 'Show', season: 1, episode: 3 }],
    ['Show/2ª Temporada/Episodio 04.mkv', { kind: 'episode', title: 'Show', season: 2, episode: 4 }],
    ['Show/Temporada 01/Episo\u0301dio 05.mkv', { kind: 'episode', title: 'Show', season: 1, episode: 5 }],
  ])('%s', (input, expected) => {
    expect(parseMediaName(input)).toMatchObject(expected);
  });
});

describe('permissões e senha', () => {
  it('mantém o catálogo e os papéis padrão', () => {
    expect(PERMISSION_CODES).toHaveLength(18);
    expect(DEFAULT_ROLES.map((r) => r.name)).toEqual([
      'Administrator',
      'Content Manager',
      'User',
      'Guest',
      'Kids',
    ]);
    expect(DEFAULT_ROLES[0]!.permissions).toEqual(PERMISSION_CODES);
    for (const role of DEFAULT_ROLES.slice(1)) {
      expect(role.permissions).not.toContain('user.manage');
      expect(role.permissions).not.toContain('admin.access');
    }
  });

  it('valida senhas', () => {
    expect(passwordProblem('curta1')).not.toBeNull();
    expect(passwordProblem('somenteletraslongas')).not.toBeNull();
    expect(passwordProblem('1234567890123')).not.toBeNull();
    expect(passwordProblem('x1'.repeat(80))).not.toBeNull();
    expect(passwordProblem('frase longa 42')).toBeNull();
  });
});

describe('extensões no nome', () => {
  it('remove somente as que o servidor aceita', () => {
    for (const extension of ['mp4', 'mkv', 'avi', 'mov', 'webm', 'mpeg', 'mpg', 'm4v', 'ts', 'm2ts', 'srt', 'vtt', 'ass']) {
      expect(parseMediaName(`Meu Video.${extension}`).title, extension).toBe('Meu Video');
    }
    for (const extension of ['wmv', 'flv', 'iso']) {
      expect(parseMediaName(`Meu Video.${extension}`).title, extension).toBe(`Meu Video ${extension}`);
    }
  });
});
