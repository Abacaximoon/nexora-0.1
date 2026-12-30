/** Download de imagens, sem rede. */
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isEngineImagePath, MetadataImageStore, removeStalePreviews } from '../src/metadata/images';

const HOSTS = ['media.kitsu.app'];
const URL_OK = 'https://media.kitsu.app/a.jpg';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]);

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'nexora-images-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const respond = (body: Uint8Array | string, type = 'image/jpeg', init: ResponseInit = {}) =>
  new Response(typeof body === 'string' ? body : Buffer.from(body), {
    ...init,
    headers: { 'content-type': type, ...init.headers },
  });
const store = (...responses: Response[]) => {
  const fetchImpl = vi.fn(async () => responses.shift()!);
  return { fetchImpl, images: new MetadataImageStore(dir, { fetchImpl: fetchImpl as unknown as typeof fetch }) };
};

describe('MetadataImageStore', () => {
  it('grava JPEG e PNG pela assinatura e reaproveita o arquivo', async () => {
    const { images, fetchImpl } = store(respond(JPEG), respond(PNG, 'application/octet-stream'));
    const first = await images.downloadArtwork('kitsu', HOSTS, URL_OK);
    expect(first!.localPath).toMatch(/^kitsu\/[0-9a-f]{32}\.jpg$/);
    expect(isEngineImagePath(first!.localPath)).toBe(true);
    await expect(images.downloadArtwork('kitsu', HOSTS, URL_OK)).resolves.toEqual(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const png = await images.downloadArtwork('kitsu', HOSTS, 'https://media.kitsu.app/b');
    expect(png!.localPath.endsWith('.png')).toBe(true);
    expect(readdirSync(path.join(dir, 'kitsu'))).toHaveLength(2);
  });

  it('não pede nada a endereço fora da lista nem sem HTTPS', async () => {
    const { images, fetchImpl } = store();
    for (const url of [
      'http://media.kitsu.app/a.jpg',
      'https://evil.example/a.jpg',
      'https://media.kitsu.app.evil.example/a.jpg',
      'https://user@media.kitsu.app/a.jpg',
      'nada',
    ]) {
      await expect(images.downloadArtwork('kitsu', HOSTS, url)).resolves.toBeNull();
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('confere cada redirecionamento', async () => {
    const to = (location: string) => new Response(null, { status: 302, headers: { location } });
    const blocked = store(to('https://evil.example/a.jpg'));
    await expect(blocked.images.downloadArtwork('kitsu', HOSTS, URL_OK)).resolves.toBeNull();
    expect(blocked.fetchImpl).toHaveBeenCalledTimes(1);
    const followed = store(to('/b.jpg'), respond(JPEG));
    await expect(followed.images.downloadArtwork('kitsu', HOSTS, URL_OK)).resolves.not.toBeNull();
  });

  it('recusa WebP, HTML, SVG, grande demais, erro HTTP e falha de rede', async () => {
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    const huge = new Uint8Array(10 * 1024 * 1024 + 1);
    huge.set(JPEG);
    const { images } = store(
      respond(webp, 'image/jpeg'),
      respond('<html></html>', 'text/html'),
      respond('<svg/>', 'image/svg+xml'),
      respond(huge),
      respond(JPEG, 'image/jpeg', { status: 404 }),
    );
    for (let index = 0; index < 6; index += 1) {
      await expect(images.downloadArtwork('kitsu', HOSTS, `${URL_OK}?${index}`)).resolves.toBeNull();
    }
  });

  it('guarda miniaturas de busca e apaga só as antigas', async () => {
    const { images } = store(respond(JPEG));
    const preview = await images.downloadPreview('kitsu', HOSTS, URL_OK);
    const folder = path.join(dir, 'engine-preview', 'kitsu');
    expect(readdirSync(folder)).toEqual([preview!.file]);
    mkdirSync(folder, { recursive: true });
    const old = path.join(folder, 'velha.jpg');
    writeFileSync(old, JPEG);
    utimesSync(old, new Date(0), new Date(0));
    await expect(removeStalePreviews(dir)).resolves.toBe(1);
    expect(readdirSync(folder)).toEqual([preview!.file]);
  });

  it('reconhece só os caminhos do motor', () => {
    const name = 'a'.repeat(32);
    expect(isEngineImagePath(`wikidata/${name}.png`)).toBe(true);
    for (const other of [`thumbnails/${name}.jpg`, `tmdb/${name}.jpg`, `kitsu/../${name}.jpg`, null]) {
      expect(isEngineImagePath(other)).toBe(false);
    }
  });
});
