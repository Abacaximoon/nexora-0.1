/** Adapter Wikidata + Wikipédia, sem rede. Todas as fixtures são SINTÉTICAS (QIDs e obras inventados). */
import { describe, expect, it, vi } from 'vitest';
import { ProviderHttp } from '../src/metadata/http';
import { wikidataAdapter } from '../src/metadata/providers/wikidata';
import type { ProviderCacheEntry } from '../src/metadata/types';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

interface Row {
  item?: string;
  p: string;
  v?: string;
  x?: string;
  e?: string;
  n?: number;
}

const entity = (id: string) => `http://www.wikidata.org/entity/${id}`;
const sparql = (rows: Row[]) =>
  json({
    results: {
      bindings: rows.map(({ item = 'Q1', e, ...rest }) =>
        Object.fromEntries(
          Object.entries({ item: entity(item), ...(e ? { e: entity(e) } : {}), ...rest }).map(([key, value]) => [
            key,
            { value: String(value) },
          ]),
        ),
      ),
    },
  });

interface Replies {
  search?: (lang: string) => unknown[];
  rows?: Row[];
  wiki?: (lang: string, title: string) => Response;
}

function setup({ search = () => [], rows = [], wiki = () => json({}, 404) }: Replies) {
  const cache = new Map<string, ProviderCacheEntry>();
  const fetch = vi.fn(async (address: string, _init?: RequestInit) => {
    const url = new URL(address);
    if (url.hostname === 'query.wikidata.org') return sparql(rows);
    if (url.hostname === 'www.wikidata.org') return json({ search: search(url.searchParams.get('language')!) });
    return wiki(url.hostname.slice(0, 2), decodeURIComponent(url.pathname.split('/').pop()!));
  });
  const http = new ProviderHttp({
    provider: 'wikidata',
    allowedHosts: wikidataAdapter.hosts,
    userAgent: 'Nexora (teste)',
    fetchImpl: fetch as never,
    sleep: async () => undefined,
    cache: {
      get: async (key) => cache.get(key) ?? null,
      set: async (key, body, expiresAt, fetchedAt = new Date()) => void cache.set(key, { body, expiresAt, fetchedAt }),
    },
  });
  return { http, fetch, cache, hosts: () => fetch.mock.calls.map((call) => new URL(call[0]).hostname) };
}

const day = (p: string, value: string, precision = 11, item?: string): Row => ({
  item,
  p,
  v: `${value}T00:00:00Z`,
  x: String(precision),
});
const named = (p: string, e: string, v: string, x = 'pt', n = 0): Row => ({ p, e, v, x, n });
const article = (v: string, x: string): Row => ({ p: 'wiki', v, x });
const page = (lang: string, extra: Record<string, unknown> = {}) =>
  json({
    type: 'standard',
    extract: `Resumo ${lang}`,
    originalimage: { source: `https://upload.wikimedia.org/wikipedia/${lang}/a/ab/Capa.jpg?utm=1`, width: 300, height: 450 },
    content_urls: { desktop: { page: `https://${lang}.wikipedia.org/wiki/Obra` } },
    ...extra,
  });

describe('search', () => {
  const hits = [
    { id: 'Q1', label: 'Obra Dois', description: 'filme sintético' },
    { id: 'Q2', label: 'Obra', description: 'série sintética' },
    { id: 'Q3', label: 'Obra' },
    { id: 'Q4', label: 'Obra', description: 'ave' },
  ];
  const rows: Row[] = [
    { item: 'Q1', p: 'isFilm' },
    { item: 'Q2', p: 'isSeries' },
    { item: 'Q3', p: 'isFilm' },
    { item: 'Q1', p: 'label', v: 'Obra Dois', x: 'pt' },
    { item: 'Q2', p: 'label', v: 'Obra (minissérie)', x: 'pt' },
    { item: 'Q3', p: 'label', v: 'Work', x: 'en' },
    { item: 'Q3', p: 'label', v: 'Obra (filme)', x: 'pt-br' },
    day('P577', '2005-07-09', 11, 'Q3'),
    day('P577', '2004-01-01', 9, 'Q3'),
    day('P580', '2011-02-03', 11, 'Q2'),
  ];

  it('filtra filmes, põe o rótulo exato primeiro e respeita a precisão da data', async () => {
    const { http, fetch } = setup({ search: () => hits, rows });
    const found = await wikidataAdapter.search(http, { title: 'obra', year: 2004, kind: 'movie', language: 'pt-BR' });
    expect(found.map((c) => c.externalId)).toEqual(['Q3', 'Q1']);
    expect(found[0]).toEqual({
      provider: 'wikidata',
      externalId: 'Q3',
      title: 'Obra',
      originalTitle: 'Work',
      year: 2004,
      overview: null,
      format: 'FILM',
      imageUrl: null,
      url: 'https://www.wikidata.org/wiki/Q3',
      startDate: null,
    });
    const [, post] = fetch.mock.calls;
    expect(post![1]).toMatchObject({
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/sparql-results+json',
        'user-agent': 'Nexora (teste)',
      },
    });
  });

  it('filtra séries, usando P580 para o ano', async () => {
    const { http } = setup({ search: () => hits, rows });
    const found = await wikidataAdapter.search(http, { title: 'Obra', year: null, kind: 'series' });
    expect(found).toMatchObject([{ externalId: 'Q2', title: 'Obra', year: 2011, format: 'TV_SERIES' }]);
  });

  it('cai para o inglês e usa chaves de cache estáveis', async () => {
    const { http, fetch, cache } = setup({ search: (lang) => (lang === 'en' ? hits : []), rows });
    const query = { title: '  Obra ', year: null, kind: 'movie' as const };
    await expect(wikidataAdapter.search(http, query)).resolves.toHaveLength(2);
    await wikidataAdapter.search(http, query);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect([...cache.keys()]).toEqual([
      'wikidata:search-entities:pt:obra',
      'wikidata:search-entities:en:obra',
      'wikidata:verify:movie:Q1,Q2,Q3,Q4',
    ]);
  });

  it('ignora IDs estranhos e não consulta o SPARQL sem candidatos', async () => {
    const { http, hosts } = setup({ search: () => [{ id: 'Q1 } DROP' }] });
    await expect(wikidataAdapter.search(http, { title: 'x', year: null, kind: 'movie' })).resolves.toEqual([]);
    expect(new Set(hosts())).toEqual(new Set(['www.wikidata.org']));
  });
});

const film: Row[] = [
  { p: 'isFilm' },
  { p: 'label', v: 'Obra', x: 'pt' },
  { p: 'label', v: 'Work', x: 'en' },
  day('P577', '2003-03-03'),
  day('P577', '2002-05-18'),
  { p: 'P2047', v: '7800', x: entity('Q25235') },
  { p: 'P2047', v: '7800', x: entity('Q11574') },
  named('P136', 'Q10', 'drama'),
  named('P136', 'Q10', 'drama film', 'en'),
  named('P136', 'Q11', 'crime film', 'en'),
  named('P495', 'Q155', 'Brasil'),
  named('P57', 'Q20', 'Pessoa Diretora', 'mul'),
  ...Array.from({ length: 14 }, (_, i) => named('P161', `Q${100 + i}`, `Ator ${i}`, 'mul', i)),
  named('P449', 'Q30', 'Emissora'),
  { p: 'P345', v: 'tt0000001' },
  { p: 'P4947', v: '123' },
  { p: 'P4983', v: '999' },
  article('Obra (filme)', 'pt'),
  article('Work (2002 film)', 'en'),
];

describe('fetch', () => {
  it('agrega as linhas do SPARQL e usa o resumo em português', async () => {
    const { http, hosts, cache } = setup({ rows: film, wiki: (lang) => page(lang) });
    const entry = await wikidataAdapter.fetch(http, 'Q1', { full: true });
    expect(entry).toMatchObject({
      kind: 'movie',
      format: 'FILM',
      url: 'https://pt.wikipedia.org/wiki/Obra',
      titles: { preferred: 'Obra', english: 'Work', synonyms: ['Work'] },
      overview: 'Resumo pt',
      startDate: '2002-05-18',
      status: null,
      runtimeMinutes: 130,
      genres: ['drama', 'crime film'],
      countries: ['Brasil'],
      studios: ['Emissora'],
      externalIds: { imdb: 'tt0000001', tmdb: '123' },
      complete: true,
    });
    expect(entry.images.poster).toEqual({
      url: 'https://upload.wikimedia.org/wikipedia/pt/a/ab/Capa.jpg',
      width: 300,
      height: 450,
      language: 'pt',
    });
    const actors = entry.credits.filter((c) => c.role === 'ACTOR');
    expect(actors).toHaveLength(12);
    expect(actors[0]).toMatchObject({ externalId: 'Q113', name: 'Ator 13', order: 0 });
    expect(entry.credits[0]).toMatchObject({ role: 'DIRECTOR', externalId: 'Q20' });
    expect(hosts()).toEqual(['query.wikidata.org', 'pt.wikipedia.org']);
    expect([...cache.keys()]).toEqual(['wikidata:item:Q1:pt', 'wikidata:wiki:pt:Obra (filme)']);
  });

  it('série: status, datas, contagem e TMDB de série', async () => {
    const rows: Row[] = [
      { p: 'isSeries' },
      { p: 'label', v: 'Série', x: 'pt' },
      day('P580', '2020-01-02'),
      { p: 'P1113', v: '8' },
      { p: 'P1113', v: '16' },
      { p: 'P4983', v: '999' },
      { p: 'P4947', v: '123' },
      named('P272', 'Q31', 'Estúdio'),
      named('P449', 'Q30', 'Emissora'),
    ];
    const running = await wikidataAdapter.fetch(setup({ rows }).http, 'Q1');
    expect(running).toMatchObject({
      kind: 'series',
      status: 'Returning Series',
      startDate: '2020-01-02',
      endDate: null,
      episodesCount: 16,
      studios: ['Estúdio'],
      externalIds: { tmdb: '999' },
      url: 'https://www.wikidata.org/wiki/Q1',
      complete: false,
    });
    const ended = await wikidataAdapter.fetch(setup({ rows: [...rows, day('P582', '2021-01-01', 9)] }).http, 'Q1');
    expect(ended).toMatchObject({ status: 'Ended', endDate: null });
  });

  it.each([
    ['404 em pt', () => json({}, 404)],
    ['desambiguação', () => page('pt', { type: 'disambiguation', originalimage: undefined })],
  ])('resumo cai para o inglês: %s', async (_label, pt) => {
    const { http } = setup({ rows: film, wiki: (lang) => (lang === 'pt' ? pt() : page(lang)) });
    const entry = await wikidataAdapter.fetch(http, 'Q1');
    expect(entry).toMatchObject({ overview: 'Resumo en', url: 'https://en.wikipedia.org/wiki/Obra' });
  });

  it('404 nas duas wikis não quebra a obra', async () => {
    const { http } = setup({ rows: film });
    await expect(wikidataAdapter.fetch(http, 'Q1')).resolves.toMatchObject({
      overview: null,
      images: { poster: null },
      complete: false,
    });
  });

  it.each([
    'https://thumb.wikimedia.org/x/Capa.png',
    'https://upload.wikimedia.org/x/Serie_logo.png',
    'https://upload.wikimedia.org/x/Capa.svg',
  ])('não usa como pôster: %s', async (source) => {
    const { http } = setup({ rows: film, wiki: (lang) => page(lang, { originalimage: { source } }) });
    await expect(wikidataAdapter.fetch(http, 'Q1')).resolves.toMatchObject({ images: { poster: null } });
  });

  it('indisponibilidade da Wikipédia é propagada', async () => {
    const { http } = setup({ rows: film, wiki: () => json({}, 503) });
    await expect(wikidataAdapter.fetch(http, 'Q1')).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('item que não é filme nem série vira not_found', async () => {
    const { http } = setup({ rows: [{ p: 'label', v: 'Ave', x: 'pt' }] });
    await expect(wikidataAdapter.fetch(http, 'Q1')).rejects.toMatchObject({ kind: 'not_found' });
  });

  it.each(['1', 'Qx', 'Q1;', 'Q1234567890123'])('QID inválido %j não chama a rede', async (id) => {
    const { http, fetch } = setup({});
    await expect(wikidataAdapter.fetch(http, id)).rejects.toMatchObject({ kind: 'not_found' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
