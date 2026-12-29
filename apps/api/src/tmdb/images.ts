import { TMDB_IMAGES } from '@nexora/catalog';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ImageSize, TmdbClient } from './client';

export const PREVIEWS = 'tmdb-preview';

const exists = (file: string) =>
  stat(file).then(
    (info) => info.isFile(),
    () => false,
  );

async function download(target: string, client: TmdbClient, size: ImageSize, source: string): Promise<void> {
  const data = await client.image(size, source);
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target.slice(0, -'.jpg'.length)}.tmp-${randomUUID()}.jpg`;
  try {
    await writeFile(temporary, data, { flag: 'wx' });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Imagem no cache persistente, compartilhada entre obras. Devolve o caminho relativo ao cache. */
export async function cacheImage(cacheDir: string, client: TmdbClient, size: ImageSize, source: string): Promise<string> {
  const name = createHash('sha256').update(`${size}${source}`).digest('hex').slice(0, 32);
  const localPath = `${TMDB_IMAGES}/${name}.jpg`;
  const target = path.join(cacheDir, localPath);
  if (await exists(target)) {
    // Reaproveitada: volta a ser "recente" para a limpeza de órfãos não a apagar antes da linha no banco.
    const now = new Date();
    await utimes(target, now, now).catch(() => undefined);
  } else {
    await download(target, client, size, source);
  }
  return localPath;
}

/** Miniatura dos resultados de busca. `file` já foi validado. */
export async function cachePreview(cacheDir: string, client: TmdbClient, file: string): Promise<string> {
  const target = path.join(cacheDir, PREVIEWS, file);
  if (!(await exists(target))) await download(target, client, 'w185', `/${file}`);
  return target;
}

export async function removeStalePreviews(cacheDir: string, maxAgeMs = 7 * 86_400_000): Promise<void> {
  const directory = path.join(cacheDir, PREVIEWS);
  for (const name of await readdir(directory).catch(() => [])) {
    const file = path.join(directory, name);
    const info = await stat(file).catch(() => null);
    if (info?.isFile() && Date.now() - info.mtimeMs > maxAgeMs) await rm(file, { force: true });
  }
}
