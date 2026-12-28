import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, readdir, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { MediaError } from './errors';

export async function computeSha256(filePath: string, signal?: AbortSignal): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath, { highWaterMark: 1024 * 1024, signal })) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

export async function pathExists(target: string): Promise<boolean> {
  return lstat(target).then(
    () => true,
    () => false,
  );
}

const code = (error: unknown) => (error as NodeJS.ErrnoException).code;
const NO_HARDLINK = new Set(['EXDEV', 'EPERM', 'ENOTSUP', 'ENOSYS', 'EOPNOTSUPP', 'EACCES', 'EMLINK', 'UNKNOWN', 'EISDIR']);

async function sameFile(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([stat(a, { bigint: true }), stat(b, { bigint: true })]);
  return left.ino !== 0n && left.ino === right.ino && left.dev === right.dev;
}

export function withSuffix(target: string, attempt: number): string {
  if (attempt === 1) return target;
  const { dir, name, ext } = path.parse(target);
  return path.join(dir, `${name} (${attempt})${ext}`);
}

export interface Placement {
  path: string;
  /** false quando o destino já era um link para a origem (retomada após falha). */
  created: boolean;
}

/**
 * Destino sem hardlink (exFAT, SMB...): reserva o nome com uma trava temporária e publica com
 * rename. Devolve false se o nome já está ocupado.
 */
async function publishByRename(temporary: string, candidate: string): Promise<boolean> {
  const lock = `${candidate}.nexora-lock.tmp`;
  try {
    await (await open(lock, 'wx')).close();
  } catch (error) {
    if (code(error) === 'EEXIST') return false;
    throw error;
  }
  try {
    if (await pathExists(candidate)) return false;
    await rename(temporary, candidate);
    return true;
  } finally {
    await unlink(lock).catch(() => undefined);
  }
}

/**
 * Coloca uma cópia (hardlink quando possível) no destino SEM remover a origem e sem sobrescrever
 * nada. O nome final só aparece com o conteúdo completo: uma queda no meio deixa apenas `.tmp`.
 * Quem chama remove a origem depois de confirmar o banco, ou o destino se algo falhar.
 */
export async function placeFile(source: string, desired: string): Promise<Placement> {
  await mkdir(path.dirname(desired), { recursive: true });
  let temporary: string | null = null;
  try {
    for (let attempt = 1; attempt <= 1000; attempt += 1) {
      const candidate = withSuffix(desired, attempt);
      try {
        await link(temporary ?? source, candidate);
        return { path: candidate, created: true };
      } catch (error) {
        if (code(error) === 'EEXIST') {
          if (!temporary && (await sameFile(source, candidate))) return { path: candidate, created: false };
          continue;
        }
        if (!NO_HARDLINK.has(code(error) ?? '')) throw error;
      }
      // Outro volume (ou sem hardlink): copia para temporário no destino e valida o tamanho.
      if (!temporary) {
        temporary = `${candidate}.${randomUUID()}.tmp`;
        await copyFile(source, temporary, constants.COPYFILE_EXCL);
        const [from, to] = await Promise.all([stat(source), stat(temporary)]);
        if (from.size !== to.size) throw new MediaError('FILE_OPERATION_FAILED', 'A cópia do arquivo ficou incompleta.');
        attempt -= 1;
        continue;
      }
      if (await publishByRename(temporary, candidate)) return { path: candidate, created: true };
    }
    throw new MediaError('FILE_OPERATION_FAILED', 'Há arquivos demais com o mesmo nome no destino.');
  } finally {
    if (temporary) await unlink(temporary).catch(() => undefined);
  }
}

/** Move sem sobrescrever; devolve o caminho final. */
export async function moveFile(source: string, desired: string): Promise<string> {
  const placed = await placeFile(source, desired);
  await unlink(source);
  return placed.path;
}

/** Só os temporários criados por placeFile; `.tmp` de terceiros nunca é tocado. */
const OWN_TEMPORARY = /\.(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|nexora-lock)\.tmp$/;

/** Apaga temporários órfãos (mais antigos que maxAgeMs) sob a pasta, sem seguir symlinks. */
export async function removeStaleTemporaries(
  directory: string,
  maxAgeMs: number,
  now = Date.now(),
): Promise<number> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  let removed = 0;
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      removed += await removeStaleTemporaries(target, maxAgeMs, now);
    } else if (entry.isFile() && OWN_TEMPORARY.test(entry.name)) {
      const info = await lstat(target).catch(() => null);
      // A cópia pode preservar o mtime da origem: vale o carimbo mais recente.
      if (!info || now - Math.max(info.mtimeMs, info.ctimeMs, info.birthtimeMs) < maxAgeMs) continue;
      await unlink(target).then(
        () => (removed += 1),
        () => undefined,
      );
    }
  }
  return removed;
}
