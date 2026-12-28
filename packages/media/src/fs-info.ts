import type { StorageStatus } from '@nexora/shared';
import { constants } from 'node:fs';
import { access, readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';

export interface DirectoryInfo {
  exists: boolean;
  isDirectory: boolean;
  readable: boolean;
  writable: boolean;
  filesystemId: string | null;
  totalBytes: number | null;
  freeBytes: number | null;
}

export interface FsProbe {
  stat(path: string): Promise<{ dev: number; isDirectory(): boolean }>;
  statfs(path: string): Promise<{ bsize: number; blocks: number; bavail: number }>;
  access(path: string, mode: number): Promise<void>;
}

const realFs: FsProbe = { stat, statfs, access };

const UNKNOWN: DirectoryInfo = {
  exists: false,
  isDirectory: false,
  readable: false,
  writable: false,
  filesystemId: null,
  totalBytes: null,
  freeBytes: null,
};

export async function inspectDirectory(path: string, fs: FsProbe = realFs): Promise<DirectoryInfo> {
  let info;
  try {
    info = await fs.stat(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { ...UNKNOWN, exists: code !== 'ENOENT' && code !== 'ENOTDIR' };
  }
  const can = (mode: number) => fs.access(path, mode).then(() => true, () => false);
  const directory = info.isDirectory();
  const readable = directory && (await can(constants.R_OK | constants.X_OK));
  // access(W_OK) falha com EROFS em montagens somente leitura no Linux.
  const writable = directory && (await can(constants.W_OK));
  const space = await fs.statfs(path).catch(() => null);
  return {
    exists: true,
    isDirectory: directory,
    readable,
    writable,
    filesystemId: String(info.dev),
    totalBytes: space ? space.bsize * space.blocks : null,
    freeBytes: space ? space.bsize * space.bavail : null,
  };
}

export function statusOf(info: DirectoryInfo): StorageStatus {
  if (!info.exists) return 'MISSING';
  if (!info.isDirectory || !info.readable) return 'UNAVAILABLE';
  return info.writable ? 'READY' : 'READ_ONLY';
}

/** Soma capacidade contando cada sistema de arquivos uma única vez. */
export function filesystemTotals(
  entries: Pick<DirectoryInfo, 'filesystemId' | 'totalBytes' | 'freeBytes'>[],
): { totalBytes: number | null; freeBytes: number | null } {
  const unique = new Map<string, { total: number; free: number }>();
  for (const entry of entries) {
    if (entry.filesystemId === null || entry.totalBytes === null || entry.freeBytes === null) continue;
    unique.set(entry.filesystemId, { total: entry.totalBytes, free: entry.freeBytes });
  }
  if (!unique.size) return { totalBytes: null, freeBytes: null };
  const values = [...unique.values()];
  return {
    totalBytes: values.reduce((sum, value) => sum + value.total, 0),
    freeBytes: values.reduce((sum, value) => sum + value.free, 0),
  };
}

export interface AvailableRoot {
  name: string;
  path: string;
  readOnly: boolean;
  writable: boolean;
  readable: boolean;
  totalBytes: number | null;
  freeBytes: number | null;
  subdirectories: { name: string; path: string; readable: boolean; writable: boolean }[];
}

/** Raízes e subpastas diretas. Symlinks são ignorados. */
export async function listRoot(root: string): Promise<AvailableRoot> {
  const info = await inspectDirectory(root);
  const entries = info.readable ? await readdir(root, { withFileTypes: true }).catch(() => []) : [];
  const names = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 200);
  const subdirectories = await Promise.all(
    names.map(async (name) => {
      const path = join(root, name);
      const { readable, writable } = await inspectDirectory(path);
      return { name, path, readable, writable };
    }),
  );
  return {
    name: root.split(/[\\/]/).filter(Boolean).at(-1) ?? root,
    path: root,
    readOnly: info.readable && !info.writable,
    writable: info.writable,
    readable: info.readable,
    totalBytes: info.totalBytes,
    freeBytes: info.freeBytes,
    subdirectories,
  };
}
