import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { filesystemTotals, inspectDirectory, statusOf, type FsProbe } from '@nexora/media';
import { isWithin, PathGuard, type PathFs } from '@nexora/media';

const enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' });

function fakeFs(links: Record<string, string>, existing: string[]): PathFs {
  return {
    async realpath(p) {
      for (const [link, target] of Object.entries(links)) {
        if (p === link || p.startsWith(`${link}/`)) return target + p.slice(link.length);
      }
      if (existing.includes(p)) return p;
      throw enoent();
    },
    async lstat() {
      throw enoent();
    },
  };
}

describe('contenção de caminhos (POSIX)', () => {
  const fs = fakeFs({ '/media/escape': '/etc', '/media/atalho': '/media/filmes' }, [
    '/',
    '/media',
    '/media/filmes',
  ]);
  const guard = new PathGuard(['/media'], fs, path.posix);

  it.each(['/media', '/media/filmes', '/media/nova/pasta', '/media/atalho', '/media/..oculta'])(
    'aceita %s',
    async (input) => {
      await expect(guard.resolve(input)).resolves.toBe(input);
    },
  );

  it.each([
    '/etc',
    '/media2',
    '/media/../etc',
    'relativo/pasta',
    '/media/\0x',
    '/media/escape',
    '/media/escape/novo',
  ])('recusa %j', async (input) => {
    await expect(guard.resolve(input)).rejects.toMatchObject({ code: 'PATH_NOT_ALLOWED' });
  });

  it('mantém pastas relativas dentro do local', async () => {
    await expect(guard.resolveInside('/media/filmes', 'acao')).resolves.toBe('/media/filmes/acao');
    for (const input of ['..', '../outro', '/media/outro']) {
      await expect(guard.resolveInside('/media/filmes', input)).rejects.toMatchObject({
        code: 'PATH_NOT_ALLOWED',
      });
    }
  });

  it('isWithin não confunde prefixos', () => {
    expect(isWithin('/media', '/media-x', path.posix)).toBe(false);
  });
});

describe('symlinks reais', () => {
  let base: string;
  beforeAll(async () => {
    base = await mkdtemp(path.join(tmpdir(), 'nexora-'));
    await mkdir(path.join(base, 'media'));
    await mkdir(path.join(base, 'fora'));
    // No Windows, junction não exige privilégio; em Linux o tipo é ignorado.
    await symlink(path.join(base, 'fora'), path.join(base, 'media', 'link'), 'junction');
  });
  afterAll(() => rm(base, { recursive: true, force: true }));

  it('rejeita link que escapa da raiz', async () => {
    const guard = new PathGuard([path.join(base, 'media')]);
    await expect(guard.resolve(path.join(base, 'media', 'link'))).rejects.toMatchObject({
      code: 'PATH_NOT_ALLOWED',
    });
    await expect(guard.resolve(path.join(base, 'media', 'link', 'x'))).rejects.toThrow();
  });
});

describe('sistema de arquivos', () => {
  it('conta cada filesystem uma vez', () => {
    expect(
      filesystemTotals([
        { filesystemId: '1', totalBytes: 100, freeBytes: 40 },
        { filesystemId: '1', totalBytes: 100, freeBytes: 40 },
        { filesystemId: '2', totalBytes: 50, freeBytes: 10 },
        { filesystemId: null, totalBytes: null, freeBytes: null },
      ]),
    ).toEqual({ totalBytes: 150, freeBytes: 50 });
    expect(filesystemTotals([])).toEqual({ totalBytes: null, freeBytes: null });
  });

  it('detecta somente leitura e ausência', async () => {
    const probe: FsProbe = {
      stat: async () => ({ dev: 7, isDirectory: () => true }),
      statfs: async () => ({ bsize: 10, blocks: 100, bavail: 5 }),
      access: async (_p, mode) => {
        if (mode === 2) throw new Error('EROFS');
      },
    };
    const info = await inspectDirectory('/x', probe);
    expect(info).toMatchObject({ readable: true, writable: false, totalBytes: 1000, freeBytes: 50, filesystemId: '7' });
    expect(statusOf(info)).toBe('READ_ONLY');
    const missing = await inspectDirectory('/y', {
      ...probe,
      stat: async () => {
        throw enoent();
      },
    });
    expect(statusOf(missing)).toBe('MISSING');
  });
});
