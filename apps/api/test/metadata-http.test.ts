/** HTTP dos provedores de metadados. Sem rede: `fetch`, relógio e espera são substituídos. */
import { describe, expect, it, vi } from 'vitest';
import { ProviderHttp, type ProviderHttpOptions } from '../src/metadata/http';
import { RequestLimiter } from '../src/metadata/rate-limit';
import { ProviderError, type ProviderCacheEntry, type ProviderCacheStore } from '../src/metadata/types';

const HOST = 'api.exemplo.test';
const URL_A = `https://${HOST}/a`;
const START = Date.UTC(2030, 0, 1);

function clock() {
  let time = START;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => time,
    advance: (ms: number) => void (time += ms),
    sleep: async (ms: number) => {
      sleeps.push(ms);
      time += ms;
    },
  };
}

function setup(reply: (url: string, call: number) => Response | Promise<Response>, options: Partial<ProviderHttpOptions> = {}) {
  const time = clock();
  let calls = 0;
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => reply(url, ++calls));
  const http = new ProviderHttp({
    provider: 'anilist',
    allowedHosts: [HOST, 'img.exemplo.test'],
    userAgent: 'Nexora (teste)',
    fetchImpl: fetch as never,
    now: time.now,
    sleep: time.sleep,
    random: () => 1,
    ...options,
  });
  return { http, fetch, ...time };
}

function memory() {
  const entries = new Map<string, ProviderCacheEntry>();
  const store: ProviderCacheStore = {
    get: async (key) => entries.get(key) ?? null,
    set: async (key, body, expiresAt, fetchedAt = new Date(START)) => void entries.set(key, { body, expiresAt, fetchedAt }),
  };
  return { entries, store };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } });
const offline = () => Promise.reject(new TypeError('fetch failed'));

describe('hosts permitidos', () => {
  it('envia User-Agent e Accept em HTTPS', async () => {
    const { http, fetch } = setup(() => json({ ok: true }));
    await expect(http.request({ url: `https://API.exemplo.test/a` })).resolves.toEqual({
      data: { ok: true },
      fromCache: false,
      stale: false,
    });
    expect(fetch.mock.calls[0]![1]).toMatchObject({
      redirect: 'manual',
      headers: { accept: 'application/json', 'user-agent': 'Nexora (teste)' },
    });
  });

  it.each([
    ['http', `http://${HOST}/a`],
    ['outro host', 'https://outro.test/a'],
    ['subdomínio', `https://x.${HOST}/a`],
    ['sufixo', `https://${HOST}.outro.test/a`],
    ['outra porta', `https://${HOST}:8443/a`],
    ['com usuário', `https://u:p@${HOST}/a`],
    ['relativa', '/a'],
  ])('bloqueia %s sem chamar a rede', async (_label, url) => {
    const { http, fetch } = setup(() => json({}));
    await expect(http.request({ url })).rejects.toMatchObject({ kind: 'blocked' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['https://outro.test/a', `http://${HOST}/a`])('não segue redirecionamento para %s', async (location) => {
    const { http, fetch } = setup(() => redirect(location));
    await expect(http.request({ url: URL_A })).rejects.toMatchObject({ kind: 'blocked' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('segue redirecionamento permitido, sem repassar a credencial a outra origem', async () => {
    const { http, fetch } = setup((_url, call) => (call === 1 ? redirect('https://img.exemplo.test/b') : json([1])));
    await expect(http.request({ url: URL_A, headers: { Authorization: 'x' } })).resolves.toMatchObject({ data: [1] });
    expect(fetch.mock.calls[1]![0]).toBe('https://img.exemplo.test/b');
    expect(fetch.mock.calls[1]![1]!.headers).not.toHaveProperty('authorization');
  });

  it('desiste depois de três redirecionamentos', async () => {
    const { http, fetch } = setup(() => redirect('/volta'));
    await expect(http.request({ url: URL_A })).rejects.toMatchObject({ kind: 'blocked' });
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});

describe('cache e deduplicação', () => {
  const input = { url: URL_A, cacheKey: 'obra:1', ttlMs: 1000 };

  it('entrada fresca evita a rede; fresh ignora o cache', async () => {
    const cache = memory();
    const { http, fetch } = setup((_url, call) => json({ call }), { cache: cache.store });
    await http.request(input);
    expect([...cache.entries.keys()]).toEqual(['anilist:obra:1']);
    await expect(http.request(input)).resolves.toEqual({ data: { call: 1 }, fromCache: true, stale: false });
    await expect(http.request({ ...input, fresh: true })).resolves.toMatchObject({ data: { call: 2 }, fromCache: false });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['rede', offline],
    ['5xx', async () => json({}, 502)],
    ['429', async () => json({}, 429)],
  ])('falha de %s devolve a entrada vencida', async (_label, failure) => {
    const cache = memory();
    const { http, advance } = setup((_url, call) => (call === 1 ? json({ velho: true }) : failure()), {
      cache: cache.store,
    });
    await http.request(input);
    advance(5000);
    await expect(http.request(input)).resolves.toEqual({ data: { velho: true }, fromCache: true, stale: true });
  });

  it('404 não usa a reserva, e sem cache a falha vira unavailable', async () => {
    const cache = memory();
    const found = setup((_url, call) => (call === 1 ? json({}) : json({}, 404)), { cache: cache.store });
    await found.http.request(input);
    found.advance(5000);
    await expect(found.http.request(input)).rejects.toMatchObject({ kind: 'not_found' });

    const { http, fetch } = setup(offline, { cache: memory().store });
    const failure = await http.request(input).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ProviderError);
    expect(failure).toMatchObject({ kind: 'unavailable', provider: 'anilist' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('cache com defeito não impede a consulta e resposta inválida não é gravada', async () => {
    const broken: ProviderCacheStore = {
      get: async () => Promise.reject(new Error('banco fora')),
      set: async () => Promise.reject(new Error('banco fora')),
    };
    await expect(setup(() => json(1), { cache: broken }).http.request(input)).resolves.toMatchObject({ data: 1 });

    const cache = memory();
    const { http } = setup(() => new Response('{'), { cache: cache.store });
    await expect(http.request(input)).rejects.toMatchObject({ kind: 'bad_response' });
    expect(cache.entries.size).toBe(0);
  });

  it('pedidos simultâneos iguais fazem uma chamada e recebem objetos separados', async () => {
    const { http, fetch } = setup(() => json({ n: 1 }));
    const [a, b] = await Promise.all([http.request(input), http.request(input)]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(a.data).toEqual(b.data);
    expect(a.data).not.toBe(b.data);
    await http.request(input);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('sem cacheKey, o corpo do POST distingue os pedidos', async () => {
    const { http, fetch } = setup(() => json({}));
    const post = (body: string) => http.request({ url: URL_A, method: 'POST', body });
    await Promise.all([post('1'), post('1'), post('2')]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('repetição e erros', () => {
  it('429 respeita Retry-After e tenta de novo', async () => {
    const { http, fetch, sleeps } = setup((_url, call) =>
      call === 1 ? json({}, 429, { 'retry-after': '1' }) : json([]),
    );
    await expect(http.request({ url: URL_A })).resolves.toMatchObject({ data: [] });
    expect(sleeps).toEqual([1000]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('429 persistente vira rate_limited, com espera limitada a 30 s', async () => {
    const date = new Date(START + 120_000).toUTCString();
    const { http, fetch, sleeps } = setup(() => json({}, 429, { 'retry-after': date }));
    await expect(http.request({ url: URL_A })).rejects.toMatchObject({ kind: 'rate_limited', status: 429 });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([30_000, 30_000]);
  });

  it('503 recua cada vez mais', async () => {
    const { http, sleeps } = setup(() => json({}, 503), { maxAttempts: 7 });
    await expect(http.request({ url: URL_A })).rejects.toMatchObject({ kind: 'unavailable', status: 503 });
    expect(sleeps).toEqual([500, 1000, 2000, 4000, 8000, 8000]);
  });

  it.each([
    [404, 'not_found'],
    [400, 'http'],
    [422, 'http'],
    [401, 'http'],
    [403, 'http'],
  ])('%i não é repetido', async (status, kind) => {
    const { http, fetch } = setup(() => json({ segredo: 'corpo' }, status));
    const failure = (await http.request({ url: URL_A }).catch((error: unknown) => error)) as ProviderError;
    expect(failure).toMatchObject({ kind, status });
    expect(failure.message).not.toContain('corpo');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['JSON inválido', () => new Response('{')],
    ['HTML', () => new Response('<!DOCTYPE html><html></html>')],
    ['content-type HTML', () => new Response('{}', { headers: { 'content-type': 'text/html' } })],
    ['corpo grande demais', () => new Response(new Uint8Array(8 * 1024 * 1024 + 1))],
  ])('%s vira bad_response', async (_label, reply) => {
    const { http, fetch } = setup(reply);
    await expect(http.request({ url: URL_A })).rejects.toMatchObject({ kind: 'bad_response' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('parse text devolve o corpo, mas recusa HTML', async () => {
    await expect(setup(() => new Response('a,b')).http.request({ url: URL_A, parse: 'text' })).resolves.toMatchObject({
      data: 'a,b',
    });
    await expect(setup(() => new Response('<html>')).http.request({ url: URL_A, parse: 'text' })).rejects.toMatchObject({
      kind: 'bad_response',
    });
  });

  it('tempo esgotado aborta o fetch e vira unavailable', async () => {
    const time = clock();
    const http = new ProviderHttp({
      provider: 'kitsu',
      allowedHosts: [HOST],
      userAgent: 'x',
      timeoutMs: 5,
      sleep: time.sleep,
      // Só termina quando o sinal do próprio cliente aborta.
      fetchImpl: ((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          const keepAlive = setTimeout(() => reject(new Error('sem abort')), 2000);
          init.signal!.addEventListener('abort', () => {
            clearTimeout(keepAlive);
            reject(new DOMException('abortado', 'AbortError'));
          });
        })) as never,
    });
    await expect(http.request({ url: URL_A })).rejects.toMatchObject({ kind: 'unavailable' });
    expect(time.sleeps).toHaveLength(2);
  });

  it('X-RateLimit-Remaining 0 segura a próxima chamada até o Reset', async () => {
    const reset = START / 1000 + 42;
    const { http, sleeps, now } = setup(() =>
      json({}, 200, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }),
    );
    await http.request({ url: URL_A });
    expect(sleeps).toEqual([]);
    await http.request({ url: URL_A });
    expect(sleeps).toEqual([42_000]);
    expect(now()).toBe(reset * 1000);
  });
});

describe('RequestLimiter', () => {
  it('a terceira chamada espera a janela, em ordem de chegada', async () => {
    const time = clock();
    const limiter = new RequestLimiter({ maxRequests: 2, windowMs: 60_000, now: time.now, sleep: time.sleep });
    const released: [number, number][] = [];
    await Promise.all(
      [1, 2, 3, 4, 5].map((id) => limiter.acquire().then(() => void released.push([id, time.now() - START]))),
    );
    expect(released).toEqual([
      [1, 0],
      [2, 0],
      [3, 60_000],
      [4, 60_000],
      [5, 120_000],
    ]);
  });

  it('combina intervalo mínimo, janelas adicionais e blockUntil', async () => {
    const time = clock();
    const limiter = new RequestLimiter({
      maxRequests: 3,
      windowMs: 1000,
      minIntervalMs: 100,
      also: [{ maxRequests: 4, windowMs: 60_000 }],
      now: time.now,
      sleep: time.sleep,
    });
    const at: number[] = [];
    const next = async () => {
      await limiter.acquire();
      at.push(time.now() - START);
    };
    for (let i = 0; i < 5; i += 1) await next();
    expect(at).toEqual([0, 100, 200, 1000, 60_000]);
    limiter.blockUntil(START + 90_000);
    limiter.blockUntil(START + 1);
    await next();
    expect(at.at(-1)).toBe(90_000);
  });

  it('não entra em laço se o relógio não avançar', async () => {
    const limiter = new RequestLimiter({ maxRequests: 1, windowMs: 1000, now: () => 0, sleep: async () => undefined });
    await limiter.acquire();
    await expect(limiter.acquire()).resolves.toBeUndefined();
  });
});
