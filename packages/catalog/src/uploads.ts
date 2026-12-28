import { isWithin } from '@nexora/media';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

/** Caminhos persistidos no banco são relativos ao diretório de uploads. */
export const uploadFiles = {
  partial: (id: string) => `.partial/${id}.part`,
  incoming: (id: string) => `.incoming/${id}.bin`,
  trash: (id: string) => `.trash/${id}.bin`,
};

export function resolveUpload(uploadsDir: string, relative: string): string {
  const absolute = path.resolve(uploadsDir, relative);
  if (!isWithin(path.resolve(uploadsDir), absolute)) throw new Error('Caminho de upload inválido.');
  return absolute;
}

export async function ensureUploadDirs(uploadsDir: string): Promise<void> {
  for (const name of ['.partial', '.incoming', '.trash']) {
    await mkdir(path.join(uploadsDir, name), { recursive: true });
  }
}
