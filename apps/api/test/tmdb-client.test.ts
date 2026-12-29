import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TmdbClient, TmdbError } from '../src/tmdb/client';
import { CredentialStore } from '../src/tmdb/credentials';

// Valores sintéticos no formato esperado; não são credenciais.
const KEY = 'a'.repeat(32);
const TOKEN = `${'b'.repeat(20)}.${'c'.repeat(40)}.${'d'.repeat(20)}`;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

function client(credential: string, respond: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  const fetch = vi.fn(async (input: URL, init: RequestInit) => respond(input, init));
  const sleep = vi.fn(async () => undefined);
  return {
    fetch,
    sleep,
    api: new TmdbClient(credential, { fetch: fetch as never, sleep, minIntervalMs: 0 }),
  };
}

describe('cliente TMDB', () => {
  it('token vai no cabeçalho e chave v3 na query, sempre para o host fixo', async () => {
    const byToken = client(TOKEN, () => json({ success: true }));
    await byToken.api.check();
    const [url, init] = byToken.fetch.mock.calls[0]!;
    expect(url.href).toBe('https://api.themoviedb.org/3/authentication');
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
    expect(init.redirect).toBe('error');

    const byKey = client(KEY, () => json({ success: true }));
    await byKey.api.check();
    const [keyUrl, keyInit] = byKey.fetch.mock.calls[0]!;
    expect(keyUrl.searchParams.get('api_key')).toBe(KEY);
    expect((keyInit.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it('busca envia somente título, ano, idioma e página', async () => {
    const { api, fetch } = client(TOKEN, () => json({ results: [], total_pages: 0 }));
    await api.search('movie', 'Obra', { year: 2000, language: 'pt-BR', page: 1 });
    await api.search('tv', 'Série', { year: null, language: 'en-US', page: 2 });
    expect(fetch.mock.calls.map(([url]) => [url.pathname, Object.fromEntries(url.searchParams)])).toEqual([
      ['/3/search/movie', { query: 'Obra', language: 'pt-BR', page: '1', include_adult: 'false', primary_release_year: '2000' }],
      ['/3/search/tv', { query: 'Série', language: 'en-US', page: '2', include_adult: 'false' }],
    ]);
  });

  it.each([
    [401, 'auth'],
    [403, 'auth'],
    [404, 'not_found'],
  ])('HTTP %s vira erro "%s", sem repetir e sem a credencial na mensagem', async (status, kind) => {
    const { api, fetch } = client(KEY, () => json({ status_message: `chave ${KEY}` }, status));
    const error = await api.check().catch((e: unknown) => e as TmdbError);
    expect(error).toBeInstanceOf(TmdbError);
    expect(error).toMatchObject({ kind });
    expect(`${(error as TmdbError).message} ${(error as TmdbError).stack}`).not.toContain(KEY);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('429 respeita Retry-After, com limite de tentativas e de espera', async () => {
    let calls = 0;
    const ok = client(TOKEN, () => (++calls === 1 ? json({}, 429, { 'retry-after': '2' }) : json({ success: true })));
    await ok.api.check();
    expect(ok.sleep).toHaveBeenCalledWith(2000);

    const busy = client(TOKEN, () => json({}, 429, { 'retry-after': '3600' }));
    await expect(busy.api.check()).rejects.toMatchObject({ kind: 'rate' });
    expect(busy.fetch).toHaveBeenCalledTimes(3);
    expect(busy.sleep).toHaveBeenLastCalledWith(10_000);
  });

  it('falha de rede repete uma vez e não repassa a URL', async () => {
    const { api, fetch } = client(KEY, () => {
      throw new TypeError(`fetch failed https://api.themoviedb.org/3/authentication?api_key=${KEY}`);
    });
    const error = (await api.check().catch((e: unknown) => e)) as TmdbError;
    expect(error.kind).toBe('unavailable');
    expect(`${error.message} ${error.stack} ${String(error.cause)}`).not.toContain(KEY);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('recusa resposta JSON acima do limite', async () => {
    const huge = `{"x":"${'a'.repeat(9 * 1024 * 1024)}"}`;
    const { api } = client(TOKEN, () => new Response(huge, { headers: { 'content-type': 'application/json' } }));
    await expect(api.check()).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('imagem: só caminho de arquivo do TMDB, tamanho conhecido e JPEG de verdade', async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const { api, fetch } = client(TOKEN, () => new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } }));
    await expect(api.image('w500', '/abc123.jpg')).resolves.toEqual(jpeg);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url.href).toBe('https://image.tmdb.org/t/p/w500/abc123.jpg');
    // A credencial não vai para o servidor de imagens.
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();

    for (const bad of ['../x.jpg', '//outro.exemplo/x.jpg', 'https://outro.exemplo/x.jpg', '/a/b.jpg', '/x.svg', '']) {
      await expect(api.image('w500', bad), bad).rejects.toBeInstanceOf(TmdbError);
    }
    expect(fetch).toHaveBeenCalledTimes(1);

    const html = client(TOKEN, () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    await expect(html.api.image('w500', '/abc.jpg')).rejects.toBeInstanceOf(TmdbError);
  });
});

describe('cofre da credencial', () => {
  let dir: string;
  let rows: Map<string, unknown>;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'nexora-tmdb-'));
    rows = new Map();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const prisma = () => {
    const client = {
      $transaction: async (run: (tx: unknown) => unknown) => run(client),
      $executeRaw: async () => 0,
      serverSetting: {
        findUnique: async ({ where }: { where: { key: string } }) =>
          rows.has(where.key) ? { key: where.key, value: rows.get(where.key) } : null,
        upsert: async ({ where, create }: { where: { key: string }; create: { value: unknown } }) =>
          void rows.set(where.key, JSON.parse(JSON.stringify(create.value))),
        deleteMany: async ({ where }: { where: { key: string } }) => void rows.delete(where.key),
      },
    };
    return client as never;
  };
  const store = (env: string | null = null) => new CredentialStore(prisma(), path.join(dir, 'config'), env);
  const stored = () => JSON.stringify([...rows]);

  it('grava cifrada, com a chave só no diretório de configuração', async () => {
    await store().save(TOKEN);
    expect(stored()).not.toContain(TOKEN);
    expect(stored()).not.toContain(TOKEN.slice(0, 20));
    const keyFile = path.join(dir, 'config', 'tmdb.key');
    expect(Buffer.from(readFileSync(keyFile, 'utf8'), 'base64')).toHaveLength(32);
    if (process.platform !== 'win32') expect(statSync(keyFile).mode & 0o777).toBe(0o600);
    // Outra instância (reinício) lê o mesmo valor.
    await expect(store().read()).resolves.toEqual({ value: TOKEN, source: 'panel', type: 'token', unreadable: false });
  });

  it('rotação troca o conteúdo e remoção apaga', async () => {
    await store().save(TOKEN);
    const before = stored();
    await store().save(KEY);
    expect(stored()).not.toBe(before);
    await expect(store().read()).resolves.toMatchObject({ value: KEY, type: 'key' });
    await store().remove();
    await expect(store().read()).resolves.toEqual({ value: null, source: null, type: null, unreadable: false });
  });

  it('chave perdida ou dado adulterado: ilegível, e salvar de novo recupera', async () => {
    await store().save(TOKEN);
    rmSync(path.join(dir, 'config', 'tmdb.key'));
    await expect(store().read()).resolves.toEqual({ value: null, source: null, type: null, unreadable: true });
    await store().save(TOKEN);
    await expect(store().read()).resolves.toMatchObject({ value: TOKEN });

    const [key, value] = [...rows][0]! as [string, Record<string, string>];
    rows.set(key, { ...value, data: Buffer.from('adulterado').toString('base64') });
    await expect(store().read()).resolves.toMatchObject({ value: null, unreadable: true });

    writeFileSync(path.join(dir, 'config', 'tmdb.key'), 'curta');
    await store().save(KEY);
    await expect(store().read()).resolves.toMatchObject({ value: KEY });
  });

  it('variável de ambiente vence a do painel', async () => {
    await store().save(TOKEN);
    await expect(store(KEY).read()).resolves.toEqual({ value: KEY, source: 'env', type: 'key', unreadable: false });
  });

  it('recusa formato desconhecido sem gravar nem repetir o valor', async () => {
    for (const bad of ['', 'abc', `${KEY}\r\nx: y`, 'a.b', 'x'.repeat(5000)]) {
      const error = await store().save(bad).catch((e: unknown) => e as Error);
      expect(error, bad.slice(0, 20)).toMatchObject({ code: 'TMDB_CREDENTIAL_INVALID' });
      if (bad.length > 8) expect((error as Error).message).not.toContain(bad);
    }
    expect(rows.size).toBe(0);
  });
});
