/** Adaptador Kitsu sem rede. As fixtures são sintéticas, não copiadas de respostas reais. */
import { describe, expect, it, vi } from 'vitest';
import { ProviderHttp } from '../src/metadata/http';
import { kitsuAdapter as adapter } from '../src/metadata/providers/kitsu';
import type { ProviderCacheEntry, ProviderCacheStore } from '../src/metadata/types';

const POSTER = 'https://media.kitsu.app/anime/1/large.jpg';
const THUMB = 'https://media.kitsu.app/episodes/1.jpg';

const anime = {
  id: '1',
  type: 'anime',
  attributes: {
    slug: 'obra-sintetica',
    synopsis: 'Resumo  <br> sintético',
    canonicalTitle: 'Obra Sintética',
    titles: { en_jp: 'Sakuhin', en_us: 'The Work', ja_jp: '作品' },
    abbreviatedTitles: ['OS'],
    averageRating: '84.38',
    userCount: 10,
    startDate: '2001-04-07',
    endDate: null,
    ageRating: 'PG',
    subtype: 'TV',
    status: 'finished',
    posterImage: { large: POSTER, medium: POSTER },
    coverImage: { original: 'https://media.kitsu.io/c.png' },
    episodeCount: 1000,
    episodeLength: 24,
  },
};

const included = [
  { id: 'c', type: 'categories', attributes: { title: 'Action' } },
  { id: 'p1', type: 'producers', attributes: { name: 'Estúdio' } },
  { id: 'p2', type: 'producers', attributes: { name: 'Distribuidora' } },
  { id: 'm1', type: 'mediaProductions', attributes: { role: 'studio' }, relationships: { company: { data: { id: 'p1' } } } },
  {
    id: 'm2',
    type: 'mediaProductions',
    attributes: { role: 'licensor' },
    relationships: { company: { data: { id: 'p2' } } },
  },
];

const episode = (number: number) => ({
  attributes: {
    number,
    canonicalTitle: number === 1 ? 'Episode 1' : `Título ${number}`,
    titles: { en_us: number === 1 ? 'O começo' : null, ja_jp: '一' },
    synopsis: null,
    description: 'Desc',
    airdate: '2001-04-07',
    length: 24,
    thumbnail: { original: number === 2 ? 'https://fora.test/x.jpg' : THUMB },
  },
});

interface Options {
  total?: number;
  mappingsStatus?: number;
  cache?: ProviderCacheStore;
}

function setup({ total = 25, mappingsStatus = 200, cache }: Options = {}) {
  const fetch = vi.fn(async (address: string, _init?: RequestInit) => {
    const url = new URL(address);
    let status = 200;
    let body: unknown;
    if (url.pathname.endsWith('/episodes')) {
      const offset = Number(url.searchParams.get('page[offset]'));
      const size = Math.max(0, Math.min(20, total - offset));
      body = {
        data: Array.from({ length: size }, (_, i) => episode(offset + i + 1)),
        links: offset + size < total ? { next: 'x' } : {},
      };
    } else if (url.pathname.endsWith('/mappings')) {
      status = mappingsStatus;
      body = {
        data: [
          { attributes: { externalSite: 'anidb', externalId: '9' } },
          { attributes: { externalSite: 'myanimelist/anime', externalId: '200' } },
        ],
      };
    } else if (url.pathname.endsWith('/anime')) {
      body = { data: [anime, { id: 'x', attributes: null }] };
    } else {
      body = { data: anime, included };
    }
    return new Response(JSON.stringify(body), { status });
  });
  const http = new ProviderHttp({
    provider: 'kitsu',
    allowedHosts: adapter.hosts,
    userAgent: 'Nexora/0.2.8 (test)',
    fetchImpl: fetch as never,
    sleep: async () => undefined,
    cache,
  });
  const episodeCalls = () => fetch.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/episodes'));
  return { http, fetch, episodeCalls };
}

function reply(body: string, status = 200) {
  return new ProviderHttp({
    provider: 'kitsu',
    allowedHosts: adapter.hosts,
    userAgent: 'Nexora/0.2.8 (test)',
    fetchImpl: (async () => new Response(body, { status })) as never,
  });
}

describe('Kitsu', () => {
  it('mapeia a busca e envia o Accept do JSON:API', async () => {
    const { http, fetch } = setup();
    await expect(adapter.search(http, { title: 'Obra & cia', year: null, kind: 'anime' })).resolves.toEqual([
      {
        provider: 'kitsu',
        externalId: '1',
        title: 'Obra Sintética',
        originalTitle: '作品',
        year: 2001,
        overview: 'Resumo sintético',
        format: 'TV',
        imageUrl: POSTER,
        url: 'https://kitsu.app/anime/obra-sintetica',
        startDate: '2001-04-07',
      },
    ]);
    expect(new URL(fetch.mock.calls[0]![0]).searchParams.get('filter[text]')).toBe('Obra & cia');
    expect(fetch.mock.calls[0]![1]!.headers).toMatchObject({ accept: 'application/vnd.api+json' });
  });

  it('normaliza a obra, pagina os episódios e usa chaves de cache estáveis', async () => {
    const entries = new Map<string, ProviderCacheEntry>();
    const cache: ProviderCacheStore = {
      get: async (key) => entries.get(key) ?? null,
      set: async (key, body, expiresAt, fetchedAt = new Date()) => void entries.set(key, { body, expiresAt, fetchedAt }),
    };
    const { http, episodeCalls } = setup({ cache });
    const entry = await adapter.fetch(http, '1', { full: true });

    expect(entry).toMatchObject({
      kind: 'anime',
      format: 'TV',
      titles: { preferred: 'Obra Sintética', romaji: 'Sakuhin', english: 'The Work', native: '作品', synonyms: ['OS'] },
      genres: ['Action'],
      studios: ['Estúdio'],
      ageRating: 'PG',
      ratings: [{ source: 'Kitsu', value: 8.438, scale: 10, votes: 10 }],
      images: { poster: { url: POSTER }, backdrop: { url: 'https://media.kitsu.io/c.png' }, logo: null },
      credits: [],
      relations: [],
      nextEpisode: null,
      externalIds: { mal: '200' },
      complete: true,
    });
    const list = entry.seasons[0]!.episodes;
    expect(list).toHaveLength(25);
    expect(list[0]).toMatchObject({ title: 'O começo', originalTitle: '一', overview: 'Desc', imageUrl: THUMB });
    expect(list[1]).toMatchObject({ title: 'Título 2', imageUrl: null });
    expect(episodeCalls()).toHaveLength(2);
    expect([...entries.keys()]).toEqual([
      'kitsu:anime:1',
      'kitsu:episodes:1:0',
      'kitsu:episodes:1:20',
      'kitsu:mappings:1',
    ]);
    for (const url of [entry.images.poster!.url, entry.images.backdrop!.url, ...list.flatMap((e) => e.imageUrl ?? [])]) {
      expect(adapter.imageHosts).toContain(new URL(url).hostname);
    }
  });

  it('para no teto de 10 páginas', async () => {
    const { http, episodeCalls } = setup({ total: 1100 });
    const entry = await adapter.fetch(http, '1', { full: true });
    expect(episodeCalls()).toHaveLength(10);
    expect(entry.seasons[0]!.episodes).toHaveLength(200);
  });

  it('sem full não pede episódios; falha nos mappings não descarta a obra', async () => {
    const { http, episodeCalls } = setup({ mappingsStatus: 404 });
    const entry = await adapter.fetch(http, '1');
    expect(entry.externalIds).toEqual({});
    expect(entry.seasons[0]!.episodes).toEqual([]);
    expect(episodeCalls()).toHaveLength(0);
  });

  it('rejeita id inválido sem chamar a rede', async () => {
    const { http, fetch } = setup();
    await expect(adapter.fetch(http, '1/../2')).rejects.toMatchObject({ kind: 'not_found' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['JSON inválido', '{', 200, 'bad_response'],
    ['corpo sem data', '{"errors":[{}]}', 200, 'bad_response'],
    ['404', '{"errors":[{}]}', 404, 'not_found'],
  ])('%s', async (_label, body, status, kind) => {
    await expect(adapter.fetch(reply(body, status), '1')).rejects.toMatchObject({ kind, provider: 'kitsu' });
  });
});
