/** Simuladores em loopback (só testes): configuração, HTTP e imagens. Sem rede. */
import { loadEnv } from '@nexora/config';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProviderHttp } from '../src/metadata/http';
import { MetadataImageStore } from '../src/metadata/images';

const BASE = 'http://127.0.0.1:4100';
const env = (value: string, extra: Record<string, string> = {}) =>
  loadEnv({ DATABASE_URL: 'postgresql://x@127.0.0.1/x_test', NEXORA_METADATA_TEST_URLS: value, ...extra }, false);

describe('NEXORA_METADATA_TEST_URLS', () => {
  it('aceita só loopback e guarda a origem', () => {
    expect(env('').metadataTestUrls).toEqual({});
    expect(env(JSON.stringify({ anilist: `${BASE}/`, kitsu: 'http://127.0.0.2:5' })).metadataTestUrls).toEqual({
      anilist: BASE,
      kitsu: 'http://127.0.0.2:5',
    });
  });

  it.each([
    'nao-json',
    '[]',
    '{"outro":"http://127.0.0.1:1"}',
    '{"anilist":"https://127.0.0.1:1"}',
    '{"anilist":"http://exemplo.test:1"}',
    '{"anilist":"http://127.0.0.1.exemplo.test:1"}',
    '{"anilist":"http://usuario:senha@127.0.0.1:1"}',
    '{"anilist":"http://127.0.0.1:1/caminho"}',
    '{"anilist":"http://127.0.0.1"}',
  ])('recusa %s sem repetir o valor', (value) => {
    expect(() => env(value)).toThrow(/NEXORA_METADATA_TEST_URLS/);
    try {
      env(value);
    } catch (error) {
      expect((error as Error).message).not.toMatch(/exemplo|senha|caminho|nao-json/);
    }
  });

  it('não vale em produção', () => {
    expect(() => env(JSON.stringify({ anilist: BASE }), { NODE_ENV: 'production' })).toThrow(/produção/);
  });
});

describe('ProviderHttp com simulador', () => {
  const json = () => new Response('{}', { headers: { 'content-type': 'application/json' } });
  const client = (fetchImpl: (url: string) => Promise<Response>) =>
    new ProviderHttp({
      provider: 'anilist',
      allowedHosts: ['api.exemplo.test', 'img.exemplo.test'],
      userAgent: 'Nexora (teste)',
      testBaseUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

  it('troca só a origem, inclusive nos redirecionamentos', async () => {
    const sent: string[] = [];
    const replies = [
      new Response(null, { status: 302, headers: { location: 'https://img.exemplo.test/b?x=2' } }),
      new Response(null, { status: 302, headers: { location: `${BASE}/c` } }),
      json(),
    ];
    const http = client(async (url) => {
      sent.push(url);
      return replies.shift()!;
    });
    await http.request({ url: 'https://api.exemplo.test/a?q=1%202' });
    expect(sent).toEqual([`${BASE}/a?q=1%202`, `${BASE}/b?x=2`, `${BASE}/c`]);
  });

  it('a lista de hosts continua valendo', async () => {
    const fetchImpl = vi.fn(async () => json());
    const http = client(fetchImpl);
    for (const url of ['https://fora.test/a', 'http://api.exemplo.test/a', 'http://127.0.0.1:9/a']) {
      await expect(http.request({ url })).rejects.toMatchObject({ kind: 'blocked' });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('imagens com simulador', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'nexora-overrides-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('baixa do simulador só o que está na lista, mantendo o nome pelo endereço original', async () => {
    const sent: string[] = [];
    const fetchImpl = (async (url: string) => {
      sent.push(url);
      return new Response(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), { headers: { 'content-type': 'image/jpeg' } });
    }) as unknown as typeof fetch;
    const images = new MetadataImageStore(dir, { fetchImpl, testUrls: { kitsu: BASE } });
    const hosts = ['media.kitsu.app'];
    await expect(images.downloadArtwork('kitsu', hosts, 'https://media.kitsu.app/a.jpg')).resolves.not.toBeNull();
    await expect(images.downloadPreview('kitsu', hosts, 'https://media.kitsu.app/p.jpg')).resolves.not.toBeNull();
    await expect(images.downloadArtwork('kitsu', hosts, 'https://fora.test/a.jpg')).resolves.toBeNull();
    await expect(images.downloadArtwork('kitsu', hosts, `${BASE}/a.jpg`)).resolves.toBeNull();
    // Sem simulador para o provedor, nada muda.
    await images.downloadArtwork('anilist', ['s4.anilist.co'], 'https://s4.anilist.co/c.jpg');
    expect(sent).toEqual([`${BASE}/a.jpg`, `${BASE}/p.jpg`, 'https://s4.anilist.co/c.jpg']);
  });
});
