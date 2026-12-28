// Simula volumes diferentes (como /uploads e /media no Docker), onde hardlink falha com EXDEV.
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moveFile, placeFile, removeStaleTemporaries } from '../src/files';

const fault = vi.hoisted(() => ({
  allowSameDirectory: true,
  sameDirectoryCode: 'EXDEV',
  copy: false,
  keepTemporary: false,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const failure = (code: string) => Object.assign(new Error(code), { code });
  return {
    ...actual,
    link: async (from: string, to: string) => {
      if (path.dirname(from) !== path.dirname(to)) throw failure('EXDEV');
      if (!fault.allowSameDirectory) throw failure(fault.sameDirectoryCode);
      return actual.link(from, to);
    },
    copyFile: async (from: string, to: string, mode?: number) => {
      if (!fault.copy) return actual.copyFile(from, to, mode);
      await actual.writeFile(to, 'cont');
      throw failure('EIO');
    },
    unlink: async (target: string) => {
      if (fault.keepTemporary && target.endsWith('.tmp')) throw failure('EIO');
      return actual.unlink(target);
    },
  };
});

describe('entre volumes', () => {
  let dir: string;
  const destination = () => path.join(dir, 'destino');
  const place = () => placeFile(path.join(dir, 'origem.mp4'), path.join(destination(), 'a.mp4'));

  beforeEach(async () => {
    Object.assign(fault, { allowSameDirectory: true, sameDirectoryCode: 'EXDEV', copy: false, keepTemporary: false });
    dir = await mkdtemp(path.join(tmpdir(), 'nexora-xdev-'));
    await writeFile(path.join(dir, 'origem.mp4'), 'conteudo');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it.each([true, false])('publica sem sobrescrever nem deixar temporários (hardlink no destino: %s)', async (allowed) => {
    fault.allowSameDirectory = allowed;
    const first = await place();
    const second = await moveFile(path.join(dir, 'origem.mp4'), path.join(destination(), 'a.mp4'));
    expect(path.basename(first.path)).toBe('a.mp4');
    expect(path.basename(second)).toBe('a (2).mp4');
    await expect(readFile(second, 'utf8')).resolves.toBe('conteudo');
    expect((await readdir(destination())).sort()).toEqual(['a (2).mp4', 'a.mp4']);
    expect(await readdir(dir)).toEqual(['destino']);
  });

  it('falha no meio da cópia não cria arquivo final', async () => {
    fault.copy = true;
    await expect(place()).rejects.toMatchObject({ code: 'EIO' });
    expect(await readdir(destination())).toEqual([]);
  });

  it('queda entre a cópia e a publicação deixa só .tmp, removido depois de velho', async () => {
    Object.assign(fault, { allowSameDirectory: false, sameDirectoryCode: 'EIO', keepTemporary: true });
    await expect(place()).rejects.toMatchObject({ code: 'EIO' });
    const left = await readdir(destination());
    expect(left).toHaveLength(1);
    expect(left[0]).toMatch(/^a\.mp4\..+\.tmp$/);

    fault.keepTemporary = false;
    await writeFile(path.join(destination(), 'de-outro-programa.tmp'), 'x');
    await expect(removeStaleTemporaries(dir, 24 * 3_600_000)).resolves.toBe(0);
    await expect(removeStaleTemporaries(dir, 24 * 3_600_000, Date.now() + 25 * 3_600_000)).resolves.toBe(1);
    expect(await readdir(destination())).toEqual(['de-outro-programa.tmp']);
  });
});
