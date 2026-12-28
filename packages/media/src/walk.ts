import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { isVideoFile } from './formats';
import { isWithin } from './paths';

const IGNORED = new Set(['@eadir', '.nexora-trash', '$recycle.bin', 'lost+found']);

export const isIgnoredName = (name: string): boolean =>
  name.startsWith('.') || IGNORED.has(name.toLowerCase()) || /\.(tmp|part)$/i.test(name);

export interface WalkResult {
  files: string[];
  /** Pastas que não puderam ser lidas. */
  errors: number;
}

/**
 * Lista vídeos sob `directory`. Links para arquivos só entram se o destino continuar dentro de
 * `boundary`; links para pastas são ignorados para evitar ciclos.
 */
export async function walkVideoFiles(directory: string, boundary: string): Promise<WalkResult> {
  const result: WalkResult = { files: [], errors: 0 };
  const realBoundary = await realpath(boundary);
  const pending = [directory];
  while (pending.length) {
    const current = pending.pop()!;
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      result.errors += 1;
      continue;
    }
    for (const entry of entries) {
      if (isIgnoredName(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
      } else if (isVideoFile(entry.name)) {
        if (entry.isSymbolicLink()) {
          const target = await realpath(full).catch(() => null);
          if (!target || !isWithin(realBoundary, target) || !(await stat(target)).isFile()) continue;
        } else if (!entry.isFile()) {
          continue;
        }
        result.files.push(full);
      }
    }
  }
  result.files.sort();
  return result;
}