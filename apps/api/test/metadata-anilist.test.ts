/** Adaptador AniList sem rede. As fixtures são sintéticas, não copiadas de respostas reais. */
import { describe, expect, it, vi } from 'vitest';
import { ProviderHttp } from '../src/metadata/http';
import { anilistAdapter as adapter, cleanText } from '../src/metadata/providers/anilist';
import type { ProviderCacheEntry, ProviderCacheStore } from '../src/metadata/types';

const COVER = 'https://s4.anilist.co/file/capa.jpg';
const BANNER = 'https://s4.anilist.co/file/banner.jpg';
const THUMB = 'https://img1.ak.crunchyroll.com/i/t.jpg';

function memory() {
  const entries = new Map<string, ProviderCacheEntry>();
  const store: ProviderCacheStore = {
    get: async (key) => entries.get(key) ?? null,
    set: async (key, body, expiresAt, fetchedAt = new Date()) => void entries.set(key, { body, expiresAt, fetchedAt }),
  };
  return { entries, store };
}

function setup(body: unknown, status = 200, cache?: ProviderCacheStore) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
    typeof body === 'string' ? new Response(body, { status }) : new Response(JSON.stringify(body), { status }),
  );
  const http = new ProviderHttp({
    provider: 'anilist',
    allowedHosts: adapter.hosts,
    userAgent: 'Nexora/0.2.8 (test)',
    fetchImpl: fetch as never,
    sleep: async () => undefined,
    cache,
  });
  const sent = (call = 0) =>
    JSON.parse(String(fetch.mock.calls[call]![1]!.body)) as { query: string; variables: Record<string, unknown> };
  return { http, fetch, sent };
}

const query = { title: '  Obra   Sintética ', year: 2001, kind: 'anime' as const };

const media = {
  id: 100,
  idMal: 200,
  format: 'TV',
  episodes: 3,
  duration: 24,
  status: 'RELEASING',
  seasonYear: 2001,
  siteUrl: 'https://anilist.co/anime/100',
  startDate: { year: 2001, month: 4, day: null },
  endDate: { year: null, month: null, day: null },
  title: { romaji: 'Sakuhin', english: null, native: '作品' },
  synonyms: ['Obra', ''],
  description: 'Uma <i>obra</i><br><br>**sintética** &amp; [curta](https://x.test).',
  averageScore: 83,
  genres: ['Action'],
  isAdult: false,
  trailer: { id: 'abc123\t', site: 'youtube', thumbnail: 'https://i.ytimg.com/vi/abc123\t/hq.jpg' },
  coverImage: { extraLarge: COVER, large: COVER },
  bannerImage: BANNER,
  studios: { nodes: [{ name: 'Estúdio A' }, { name: '' }] },
  nextAiringEpisode: { episode: 4, airingAt: 1_900_000_000 },
  streamingEpisodes: [
    { title: 'Episode 3', thumbnail: 'https://fora.test/t.jpg' },
    { title: 'Episode 2 - Segundo', thumbnail: THUMB },
    { title: 'EPISODE 1 - Primeiro - Parte 1', thumbnail: 'http://img1.ak.crunchyroll.com/t.jpg' },
    { title: 'Episode 1 - Repetido', thumbnail: THUMB },
    { title: 'Episode 2.5 - Meio', thumbnail: THUMB },
    { title: 'Especial sem número', thumbnail: THUMB },
  ],
  relations: {
    edges: [
      {
        relationType: 'SEQUEL',
        node: {
          id: 101,
          type: 'ANIME',
          format: 'TV',
          episodes: 12,
          startDate: { year: 2002, month: 1, day: 5 },
          title: { romaji: 'Sakuhin 2' },
        },
      },
      { relationType: 'SUMMARY', node: { id: 102, type: 'ANIME', format: 'MOVIE', title: { english: 'Resumo' } } },
      { relationType: 'ADAPTATION', node: { id: 103, type: 'MANGA' } },
    ],
  },
  staff: {
    edges: [
      { role: 'Original Creator', node: { id: 1, name: { full: 'Autora' }, image: { large: COVER } } },
      { role: 'Director (eps 1-3)', node: { id: 2, name: { full: 'Diretor' }, image: { large: 'https://fora.test/i' } } },
      { role: 'Director', node: { id: 2, name: { full: 'Diretor' } } },
      { role: 'Script (ep 2)', node: { id: 3, name: { full: 'Roteirista' } } },
      { role: 'Producer', node: { id: 4, name: { full: 'Produtora' } } },
      { role: 'Producer (English)', node: { id: 5, name: { full: 'Dublagem' } } },
      { role: 'ADR Director (English)', node: { id: 6, name: { full: 'ADR' } } },
      { role: 'Art Director', node: { id: 7, name: { full: 'Arte' } } },
    ],
  },
  characters: {
    edges: [
      { node: { name: { full: 'Herói' } }, voiceActors: [{ id: 8, name: { full: 'Voz' }, image: { large: COVER } }] },
    ],
  },
};

describe('AniList: busca', () => {
  const page = {
    data: {
      Page: {
        media: [
          {
            id: 100,
            format: 'MOVIE',
            seasonYear: 1999,
            startDate: { year: null },
            title: { romaji: 'Sakuhin', english: 'The Work', native: '作品' },
            description: 'Advertising: texto',
            coverImage: { large: COVER },
            siteUrl: 'https://anilist.co/anime/100',
          },
          null,
        ],
      },
    },
  };

  it('mapeia o candidato e envia o texto só como variável', async () => {
    const { http, sent } = setup(page);
    await expect(adapter.search(http, query)).resolves.toEqual([
      {
        provider: 'anilist',
        externalId: '100',
        title: 'The Work',
        originalTitle: '作品',
        year: 1999,
        overview: 'texto',
        format: 'MOVIE',
        imageUrl: COVER,
        url: 'https://anilist.co/anime/100',
        startDate: null,
      },
    ]);
    expect(sent().variables).toEqual({ search: 'Obra Sintética' });
    expect(sent().query).not.toContain('Sintética');
    expect(sent().query).not.toContain('format: MOVIE');
  });

  it('filme restringe o formato; cacheKey não depende de caixa nem espaços', async () => {
    const cache = memory();
    const { http, fetch, sent } = setup(page, 200, cache.store);
    await adapter.search(http, { ...query, kind: 'movie' });
    await adapter.search(http, { ...query, kind: 'movie', title: 'OBRA SINTÉTICA' });
    expect(sent().query).toContain('format: MOVIE');
    expect([...cache.entries.keys()]).toEqual(['anilist:search:obra sintética:movie']);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('título vazio não chama a rede', async () => {
    const { http, fetch } = setup(page);
    await expect(adapter.search(http, { ...query, title: '  ' })).resolves.toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('AniList: detalhes', () => {
  it('normaliza a obra', async () => {
    const cache = memory();
    const { http, sent } = setup({ data: { Media: media } }, 200, cache.store);
    const entry = await adapter.fetch(http, '100', { full: true });
    expect(sent().variables).toEqual({ id: 100 });
    expect([...cache.entries.keys()]).toEqual(['anilist:media:100']);
    expect(entry).toMatchObject({
      externalId: '100',
      kind: 'anime',
      format: 'TV',
      startDate: '2001-04-01',
      endDate: null,
      status: 'RELEASING',
      titles: { preferred: 'Sakuhin', english: null, native: '作品', synonyms: ['Obra'] },
      overview: 'Uma obra sintética & curta.',
      studios: ['Estúdio A'],
      ageRating: null,
      ratings: [{ source: 'AniList', value: 8.3, scale: 10, votes: null, url: 'https://anilist.co/anime/100' }],
      images: { poster: { url: COVER }, backdrop: { url: BANNER }, logo: null },
      nextEpisode: { number: 4, airDate: new Date(1_900_000_000_000).toISOString() },
      externalIds: { mal: '200' },
      trailers: [
        {
          site: 'youtube',
          id: 'abc123',
          url: 'https://www.youtube.com/watch?v=abc123',
          thumbnail: 'https://i.ytimg.com/vi/abc123/hq.jpg',
        },
      ],
      complete: true,
    });
    expect(entry.relations).toEqual([
      {
        relation: 'SEQUEL',
        externalId: '101',
        format: 'TV',
        title: 'Sakuhin 2',
        startDate: '2002-01-05',
        episodesCount: 12,
      },
      { relation: 'OTHER', externalId: '102', format: 'MOVIE', title: 'Resumo', startDate: null, episodesCount: null },
    ]);
    expect(entry.seasons[0]!.episodes.map((e) => [e.episodeNumber, e.title, e.imageUrl, e.runtimeMinutes])).toEqual([
      [1, 'Primeiro - Parte 1', null, 24],
      [2, 'Segundo', THUMB, 24],
      [3, null, null, 24],
    ]);
    expect(entry.credits.map((c) => [c.role, c.name, c.character, c.order])).toEqual([
      ['CREATOR', 'Autora', null, 0],
      ['DIRECTOR', 'Diretor', null, 1],
      ['WRITER', 'Roteirista', null, 2],
      ['PRODUCER', 'Produtora', null, 3],
      ['ACTOR', 'Voz', 'Herói', 4],
    ]);
    const urls = [
      entry.images.poster!.url,
      entry.images.backdrop!.url,
      ...entry.seasons[0]!.episodes.flatMap((e) => e.imageUrl ?? []),
      ...entry.credits.flatMap((c) => c.imageUrl ?? []),
    ];
    for (const url of urls) expect(adapter.imageHosts).toContain(new URL(url).hostname);
  });

  it('converte numeração corrida da franquia e marca adulto', async () => {
    const streamingEpisodes = [{ title: 'Episode 28 - c' }, { title: 'Episode 26 - a' }, { title: 'Episode 27 - b' }];
    const { http } = setup({ data: { Media: { ...media, format: 'MOVIE', isAdult: true, streamingEpisodes } } });
    const entry = await adapter.fetch(http, '100');
    expect(entry).toMatchObject({ kind: 'movie', ageRating: '18+' });
    expect(entry.seasons[0]!.episodes.map((e) => [e.episodeNumber, e.absoluteNumber, e.title])).toEqual([
      [1, 26, 'a'],
      [2, 27, 'b'],
      [3, 28, 'c'],
    ]);
  });

  it('descarta a lista que não é desta obra (mais episódios que o total)', async () => {
    const streamingEpisodes = [1, 2, 3, 4].map((n) => ({ title: `Episode ${n} - x` }));
    const { http } = setup({ data: { Media: { ...media, streamingEpisodes } } });
    const entry = await adapter.fetch(http, '100');
    expect(entry.seasons[0]!.episodes).toEqual([]);
  });

  it.each(['', 'abc', '1 or 2', '-1', '12345678901'])('rejeita o id %j sem chamar a rede', async (id) => {
    const { http, fetch } = setup({});
    await expect(adapter.fetch(http, id)).rejects.toMatchObject({ kind: 'not_found' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['errors do GraphQL', { errors: [{ message: 'x' }], data: null }, 200, 'bad_response'],
    ['JSON inválido', '{', 200, 'bad_response'],
    ['404', { errors: [] }, 404, 'not_found'],
  ])('%s', async (_label, body, status, kind) => {
    const { http } = setup(body, status);
    await expect(adapter.fetch(http, '100')).rejects.toMatchObject({ kind, provider: 'anilist' });
  });

  it('erro guardado no cache provoca nova consulta', async () => {
    const cache = memory();
    cache.entries.set('anilist:media:100', {
      body: '{"errors":[{}]}',
      expiresAt: new Date(Date.now() + 60_000),
      fetchedAt: new Date(),
    });
    const { http, fetch } = setup({ data: { Media: media } }, 200, cache.store);
    await expect(adapter.fetch(http, '100')).resolves.toMatchObject({ externalId: '100' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('cleanText devolve null para vazio', () => {
    expect(cleanText('<br> ')).toBeNull();
    expect(cleanText(null)).toBeNull();
    expect(cleanText('a &#x26; b &desconhecida;')).toBe('a & b &desconhecida;');
  });
});
