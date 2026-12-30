/** Adapter do Jikan, sem rede. Todas as fixtures são SINTÉTICAS, no formato documentado da API v4. */
import { describe, expect, it, vi } from 'vitest';
import { ProviderHttp } from '../src/metadata/http';
import { jikanAdapter } from '../src/metadata/providers/jikan';

function setup(reply: (url: URL) => Response) {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => reply(new URL(url)));
  const http = new ProviderHttp({
    provider: 'jikan',
    allowedHosts: jikanAdapter.hosts,
    userAgent: 'Nexora (teste)',
    fetchImpl: fetch as never,
    sleep: async () => undefined,
  });
  return { http, fetch, urls: () => fetch.mock.calls.map((call) => call[0]) };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const anime = {
  mal_id: 900001,
  url: 'https://myanimelist.net/anime/900001',
  images: {
    jpg: { large_image_url: 'https://cdn.myanimelist.net/images/a.jpg' },
    webp: { large_image_url: 'https://cdn.myanimelist.net/images/a.webp' },
  },
  trailer: { youtube_id: 'sintetico', url: 'https://www.youtube.com/watch?v=sintetico', images: {} },
  title: 'Sakuhin Sintetico',
  title_english: 'Synthetic Work',
  title_japanese: '合成作品',
  title_synonyms: ['Obra Sintética'],
  type: 'TV',
  episodes: 3,
  status: 'Finished Airing',
  aired: { from: '2001-04-03T00:00:00+00:00', to: '2001-06-20T00:00:00+00:00' },
  duration: '24 min per ep',
  rating: 'PG-13 - Teens 13 or older',
  score: 8.1,
  scored_by: 1000,
  synopsis: 'Resumo sintético.\n\n[Written by MAL Rewrite]',
  year: null,
  studios: [{ mal_id: 1, name: 'Estúdio A' }],
  producers: [{ mal_id: 2, name: 'Produtora B' }],
  genres: [{ mal_id: 3, name: 'Action' }],
  themes: [{ mal_id: 4, name: 'Space' }],
  demographics: [{ mal_id: 3, name: 'Action' }],
  relations: [
    { relation: 'Sequel', entry: [{ mal_id: 900002, type: 'anime', name: 'Continuação' }] },
    { relation: 'Side story', entry: [{ mal_id: 900003, type: 'anime', name: 'Lateral' }] },
    { relation: 'Adaptation', entry: [{ mal_id: 5, type: 'manga', name: 'Mangá' }] },
    { relation: 'Summary', entry: [{ mal_id: 900004, type: 'anime', name: 'Resumo' }] },
  ],
};

const ep = (mal_id: number, extra: Record<string, unknown> = {}) => ({
  mal_id,
  title: `Título ${mal_id}`,
  title_japanese: null,
  title_romanji: null,
  aired: '2001-04-03T00:00:00+09:00',
  score: 4.5,
  filler: false,
  recap: false,
  ...extra,
});

describe('search', () => {
  it('normaliza os candidatos e usa sfw/limit', async () => {
    const { http, urls } = setup(() => json({ data: [anime, { mal_id: 7, title: null }] }));
    const found = await jikanAdapter.search(http, { title: ' Obra & Cia ', year: null, kind: 'anime' });
    expect(urls()).toEqual(['https://api.jikan.moe/v4/anime?q=Obra%20%26%20Cia&limit=10&sfw=true']);
    expect(found).toEqual([
      {
        provider: 'jikan',
        externalId: '900001',
        title: 'Synthetic Work',
        originalTitle: '合成作品',
        year: 2001,
        overview: 'Resumo sintético.',
        format: 'TV',
        imageUrl: 'https://cdn.myanimelist.net/images/a.webp',
        url: anime.url,
        startDate: '2001-04-03',
      },
    ]);
  });

  it('título vazio não chama a rede', async () => {
    const { http, fetch } = setup(() => json({}));
    await expect(jikanAdapter.search(http, { title: '  ', year: null, kind: 'anime' })).resolves.toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('fetch', () => {
  it('monta a obra, as relações e pagina os episódios', async () => {
    const { http, urls } = setup((url) => {
      if (url.pathname.endsWith('/full')) return json({ data: anime });
      return url.searchParams.get('page') === '1'
        ? json({ pagination: { has_next_page: true }, data: [ep(1, { title: 'Episode 1', title_romanji: 'Hajimari' })] })
        : json({
            pagination: { has_next_page: false },
            data: [ep(2, { filler: true, score: 0 }), ep(3, { recap: true, title: 'Episode 3', filler: null })],
          });
    });
    const entry = await jikanAdapter.fetch(http, '900001', { full: true });
    expect(urls()).toEqual([
      'https://api.jikan.moe/v4/anime/900001/full',
      'https://api.jikan.moe/v4/anime/900001/episodes?page=1',
      'https://api.jikan.moe/v4/anime/900001/episodes?page=2',
    ]);
    expect(entry).toMatchObject({
      externalId: '900001',
      kind: 'anime',
      format: 'TV',
      episodesCount: 3,
      startDate: '2001-04-03',
      endDate: '2001-06-20',
      overview: 'Resumo sintético.',
      genres: ['Action', 'Space'],
      studios: ['Estúdio A'],
      countries: [],
      runtimeMinutes: 24,
      ratings: [{ source: 'MyAnimeList', value: 8.1, scale: 10, votes: 1000 }],
      credits: [{ externalId: '2', name: 'Produtora B', role: 'PRODUCER' }],
      externalIds: { mal: '900001' },
      trailers: [{ site: 'YouTube', id: 'sintetico' }],
      complete: true,
    });
    expect(entry.titles).toMatchObject({ preferred: 'Synthetic Work', romaji: 'Sakuhin Sintetico' });
    expect(entry.relations.map((r) => [r.relation, r.externalId])).toEqual([
      ['SEQUEL', '900002'],
      ['SIDE_STORY', '900003'],
      ['OTHER', '900004'],
    ]);
    expect(entry.seasons).toHaveLength(1);
    expect(entry.seasons[0]!.episodes).toMatchObject([
      { episodeNumber: 1, title: 'Hajimari', airDate: '2001-04-03', rating: 4.5, filler: false, special: null },
      { episodeNumber: 2, filler: true, rating: null },
      { episodeNumber: 3, title: 'Episode 3', filler: null, recap: true, special: 'RECAP' },
    ]);
  });

  it('para no teto de 12 páginas', async () => {
    const { http, fetch } = setup((url) =>
      url.pathname.endsWith('/full')
        ? json({ data: anime })
        : json({ pagination: { has_next_page: true }, data: [ep(Number(url.searchParams.get('page')))] }),
    );
    const entry = await jikanAdapter.fetch(http, '900001', { full: true });
    expect(fetch).toHaveBeenCalledTimes(13);
    expect(entry.seasons[0]!.episodes).toHaveLength(12);
  });

  it('sem full não baixa episódios; sem dados não inventa nada', async () => {
    const { http, fetch } = setup(() => json({ data: { mal_id: 8, title: 'Só o nome', score: 0, duration: 'Unknown' } }));
    const entry = await jikanAdapter.fetch(http, '8');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(entry).toMatchObject({ ratings: [], runtimeMinutes: null, seasons: [], complete: false, overview: null });
    expect(entry.images.poster).toBeNull();
  });

  it('404 nos episódios é só ausência deles', async () => {
    const { http } = setup((url) => (url.pathname.endsWith('/full') ? json({ data: anime }) : json({}, 404)));
    await expect(jikanAdapter.fetch(http, '900001', { full: true })).resolves.toMatchObject({ seasons: [] });
  });

  it.each([
    ['404', () => json({}, 404), 'not_found'],
    ['429', () => json({}, 429), 'rate_limited'],
    ['HTML', () => new Response('<!DOCTYPE html><html></html>'), 'bad_response'],
    ['corpo sem data', () => json({}), 'bad_response'],
  ])('erro %s', async (_label, reply, kind) => {
    const { http } = setup(reply);
    await expect(jikanAdapter.fetch(http, '1', { full: true })).rejects.toMatchObject({ kind, provider: 'jikan' });
  });

  it.each(['abc', '1/../2', '123456789', ''])('ID inválido %j não chama a rede', async (id) => {
    const { http, fetch } = setup(() => json({}));
    await expect(jikanAdapter.fetch(http, id)).rejects.toMatchObject({ kind: 'not_found' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
