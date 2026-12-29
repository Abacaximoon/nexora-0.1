/** Cliente e tradução do TVmaze. Nenhuma chamada real: `fetch` é substituído. */
import { describe, expect, it, vi } from 'vitest';
import { imagePath, plainText, TvmazeClient, TvmazeError } from '../src/tvmaze/client';
import { candidate, toWork } from '../src/tvmaze/details';

const BASE = 'https://static.tvmaze.com/uploads/images';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function client(reply: (url: URL) => Response | Promise<Response>, options = {}) {
  const fetch = vi.fn(async (url: URL | string, _init?: RequestInit) => reply(url as URL));
  const sleep = vi.fn(async (_ms: number) => undefined);
  const api = new TvmazeClient({ fetch: fetch as never, sleep, minIntervalMs: 0, ...options });
  return { api, fetch, sleep };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

describe('origens e privacidade', () => {
  it('só fala com os endereços fixos do TVmaze, sem credencial e sem seguir redirecionamento', async () => {
    const { api, fetch } = client((url) => (url.pathname.startsWith('/uploads') ? new Response(jpeg) : json([])));
    await api.search('Ben 10');
    await api.show(951);
    await api.image('medium_portrait/6/16288.jpg');
    const urls = fetch.mock.calls.map(([url]) => String(url));
    expect(urls[0]).toBe('https://api.tvmaze.com/search/shows?q=Ben+10');
    expect(urls[1]).toContain('https://api.tvmaze.com/shows/951?');
    expect(urls[2]).toBe(`${BASE}/medium_portrait/6/16288.jpg`);
    for (const [, init] of fetch.mock.calls) {
      expect(init).toMatchObject({ redirect: 'error' });
      expect(Object.keys(init!.headers as object).map((name) => name.toLowerCase()).sort()).toEqual([
        'accept',
        'user-agent',
      ]);
    }
  });

  it.each([
    ['outra origem', 'https://exemplo.test/uploads/images/medium_portrait/6/1.jpg'],
    ['http', 'http://static.tvmaze.com/uploads/images/medium_portrait/6/1.jpg'],
    ['parecida', 'https://static.tvmaze.com.exemplo.test/uploads/images/medium_portrait/6/1.jpg'],
    ['traversal', `${BASE}/medium_portrait/../../x.jpg`],
    ['outro tipo', `${BASE}/medium_portrait/6/1.svg`],
    ['com consulta', `${BASE}/medium_portrait/6/1.jpg?x=1`],
  ])('recusa imagem de %s', (_label, url) => {
    expect(imagePath(url)).toBeNull();
  });

  it('aceita o caminho de imagem do TVmaze', () => {
    expect(imagePath(`${BASE}/original_untouched/225/563589.jpg`)).toBe('original_untouched/225/563589.jpg');
  });

  it('não baixa caminho fora do formato', async () => {
    const { api, fetch } = client(() => new Response(jpeg));
    await expect(api.image('../../segredo.jpg')).rejects.toBeInstanceOf(TvmazeError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('limites', () => {
  it('429 espera o Retry-After e tenta de novo', async () => {
    let calls = 0;
    const { api, sleep } = client(() => (++calls === 1 ? json({}, 429, { 'retry-after': '3' }) : json([])));
    await expect(api.search('x')).resolves.toEqual([]);
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  it('429 persistente desiste com o motivo', async () => {
    const { api, fetch } = client(() => json({}, 429));
    await expect(api.search('x')).rejects.toMatchObject({ kind: 'rate' });
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('respeita o intervalo entre chamadas da API', async () => {
    const waits: number[] = [];
    const { api } = client(() => json([]), {
      minIntervalMs: 500,
      sleep: async (ms: number) => void waits.push(ms),
    });
    await Promise.all([api.search('a'), api.search('b'), api.search('c')]);
    expect(waits.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...waits)).toBeGreaterThan(400);
  });

  it('404 e resposta inválida têm motivos próprios', async () => {
    await expect(client(() => json({}, 404)).api.show(1)).rejects.toMatchObject({ kind: 'not_found' });
    await expect(client(() => new Response('<html>')).api.search('x')).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('recusa resposta grande demais e imagem que não é imagem', async () => {
    const huge = client(() => new Response(new Uint8Array(9 * 1024 * 1024)));
    await expect(huge.api.search('x')).rejects.toMatchObject({ kind: 'unavailable' });
    const fake = client(() => new Response('<html>'));
    await expect(fake.api.image('medium_portrait/6/1.jpg')).rejects.toMatchObject({ kind: 'unavailable' });
    const real = client(() => new Response(png));
    await expect(real.api.image('original_untouched/6/1.png')).resolves.toEqual(png);
  });
});

describe('texto', () => {
  it('remove HTML e decodifica entidades', () => {
    expect(plainText('<p>Ben &amp; <b>Gwen</b><script>alert(1)</script></p><p>Max&#39;s van</p>')).toBe(
      "Ben & Gwen\nMax's van",
    );
    expect(plainText('<img src=x onerror=alert(1)>')).toBeNull();
    expect(plainText('')).toBeNull();
    expect(plainText(null)).toBeNull();
  });
});

const show = {
  id: 951,
  name: 'Ben 10',
  type: 'Animation',
  url: 'https://www.tvmaze.com/shows/951/ben-10',
  language: 'English',
  premiered: '2005-12-27',
  genres: ['Action', 'Science-Fiction', 'Inexistente'],
  rating: { average: 6.6 },
  network: { name: 'Cartoon Network' },
  summary: '<p>Sinopse <b>da</b> série</p>',
  image: { medium: `${BASE}/medium_portrait/6/1.jpg`, original: `${BASE}/original_untouched/6/1.jpg` },
  _embedded: {
    seasons: [{ number: 1, name: '', summary: '', image: { original: `${BASE}/original_untouched/6/2.jpg` } }],
    episodes: [
      { season: 1, number: 1, name: 'Um', airdate: '2005-12-27', summary: '<p>Primeiro</p>', image: { original: `${BASE}/original_untouched/6/3.jpg` } },
      { season: 1, number: null, name: 'Especial', airdate: '2006-01-01' },
      { season: 2, number: 1, name: 'Episode 1', airdate: '' },
    ],
    cast: [
      { person: { id: 5, name: 'Dubladora', image: { medium: `${BASE}/medium_portrait/6/4.jpg` } }, character: { name: 'Ben' } },
      { person: { id: 5, name: 'Dubladora' }, character: { name: 'Outro' } },
    ],
    crew: [
      { type: 'Creator', person: { id: 7, name: 'Criador' } },
      { type: 'Executive Producer', person: { id: 8, name: 'Produtor' } },
    ],
    images: [
      { type: 'poster', resolutions: { original: { url: `${BASE}/original_untouched/6/1.jpg` } } },
      { type: 'background', resolutions: { original: { url: `${BASE}/original_untouched/6/5.jpg` } } },
    ],
  },
};

describe('dados da série', () => {
  it('resultado de busca em texto puro, com o ano', () => {
    expect(candidate(show)).toEqual({
      id: 951,
      title: 'Ben 10',
      originalTitle: null,
      year: 2005,
      overview: 'Sinopse da série',
      posterPath: 'medium_portrait/6/1.jpg',
      network: 'Cartoon Network',
      language: 'English',
      url: 'https://www.tvmaze.com/shows/951/ben-10',
    });
  });

  it('traduz para o que o catálogo guarda', () => {
    const { work, seasons } = toWork(show);
    expect(work.fields).toEqual({
      title: 'Ben 10',
      originalTitle: 'Ben 10',
      year: 2005,
      overview: 'Sinopse da série',
      contentRating: null,
      genres: ['Animação', 'Ação', 'Ficção científica'],
      firstAirDate: '2005-12-27',
    });
    expect(work.rating).toEqual({ average: 6.6, votes: null });
    expect(work.url).toBe('https://www.tvmaze.com/shows/951/ben-10');
    expect(work.posterPath).toBe('original_untouched/6/1.jpg');
    expect(work.backdropPath).toBe('original_untouched/6/5.jpg');
    expect(work.seasonPosters.get(1)).toBe('original_untouched/6/2.jpg');
    expect(work.cast).toEqual([
      { id: 5, name: 'Dubladora', character: 'Ben', role: 'ACTOR', profilePath: 'medium_portrait/6/4.jpg' },
      { id: 7, name: 'Criador', character: null, role: 'WRITER', profilePath: null },
    ]);
    expect(seasons.get(1)!.episodes.get(1)).toEqual({
      title: 'Um',
      overview: 'Primeiro',
      airDate: '2005-12-27',
      stillPath: 'original_untouched/6/3.jpg',
    });
    // Especiais não têm número; "Episode 1" não é um título.
    expect(seasons.get(1)!.episodes.size).toBe(1);
    expect(seasons.get(2)!.episodes.get(1)).toMatchObject({ title: null, airDate: null });
    expect(seasons.get(1)!.title).toBeNull();
  });

  it('link de origem só se for do próprio TVmaze', () => {
    expect(toWork({ ...show, url: 'https://exemplo.test/x' }).work.url).toBe('https://www.tvmaze.com/shows/951');
  });
});
