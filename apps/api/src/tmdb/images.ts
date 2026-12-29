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

/**
 * Guarda uma imagem no cache persistente, compartilhada entre obras: baixa só se faltar, e o arquivo
 * aparece completo ou não aparece.
 */
export async function storeImage(target: string, fetchImage: () => Promise<Buffer>): Promise<void> {
  if (await exists(target)) {
    // Reaproveitada: volta a ser "recente" para a limpeza de órfãos não a apagar antes da linha no banco.
    const now = new Date();
    await utimes(target, now, now).catch(() => undefined);
    return;
  }
  const data = await fetchImage();
  await mkdir(path.dirname(target), { recursive: true });
  const extension = path.extname(target);
  const temporary = `${target.slice(0, -extension.length)}.tmp-${randomUUID()}${extension}`;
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
  await storeImage(path.join(cacheDir, localPath), () => client.image(size, source));
  return localPath;
}

/** Miniatura dos resultados de busca. `file` já foi validado. */
export async function cachePreview(cacheDir: string, client: TmdbClient, file: string): Promise<string> {
  const target = path.join(cacheDir, PREVIEWS, file);
  await storeImage(target, () => client.image('w185', `/${file}`));
  return target;
}

export async function removeStalePreviews(
  cacheDir: string,
  folder = PREVIEWS,
  maxAgeMs = 7 * 86_400_000,
): Promise<void> {
  const directory = path.join(cacheDir, folder);
  for (const name of await readdir(directory).catch(() => [])) {
    const file = path.join(directory, name);
    const info = await stat(file).catch(() => null);
    if (info?.isFile() && Date.now() - info.mtimeMs > maxAgeMs) await rm(file, { force: true });
  }
}
