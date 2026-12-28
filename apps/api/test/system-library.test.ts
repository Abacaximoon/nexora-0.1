import 'reflect-metadata';
import { PathGuard } from '@nexora/media';
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertNoOverlap } from '../src/libraries/library.writer';
import { ensureSystemLibrary, SYSTEM_FOLDER, syncSystemAccess } from '../src/libraries/system-library';

interface Folder { libraryId: string; storageLocationId: string; relativePath: string }
interface Location { id: string; name: string; path: string; filesystemId: string | null }

/** Banco em memória apenas com o que o provisionamento usa. */
function fakeDb(locations: Location[] = []) {
  const libraries: Record<string, unknown>[] = [];
  const folders: Folder[] = [];
  const access: { roleId: string; libraryId: string }[] = [];
  const locks: number[] = [];
  const db = {
    $executeRaw: async () => void locks.push(1),
    library: {
      findFirst: async () => {
        const found = libraries.find((l) => l.isSystem);
        return found ? { ...found, folders: folders.filter((f) => f.libraryId === found.id) } : null;
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = libraries.find((l) => l.id === where.id);
        return found ? { ...found, folders: folders.filter((f) => f.libraryId === where.id) } : null;
      },
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> & { access: { create: { roleId: string }[] } } }) => {
        const { access: rows, ...rest } = data;
        const library = { id: 'sys', ...rest };
        libraries.push(library);
        access.push(...rows.create.map((r) => ({ ...r, libraryId: 'sys' })));
        return library;
      },
    },
    role: {
      findMany: async () => [{ id: 'admin' }, { id: 'user' }],
    },
    storageLocation: {
      findMany: async () => [...locations],
      create: async ({ data }: { data: Omit<Location, 'id'> }) => {
        const location = { ...data, id: `loc${locations.length + 1}` };
        locations.push(location);
        return location;
      },
    },
    libraryFolder: {
      create: async ({ data }: { data: Folder }) => void folders.push(data),
    },
  };
  return { db: db as never, libraries, folders, access, locations, locks };
}

describe('biblioteca de sistema', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'nexora-sys-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('sem local cadastrado usa uma raiz gravável e uma pasta reservada, uma única vez', async () => {
    const state = fakeDb();
    const guard = new PathGuard([root]);
    const first = await ensureSystemLibrary(state.db, guard, []);
    const second = await ensureSystemLibrary(state.db, guard, []);
    expect(second.id).toBe(first.id);
    expect(state.libraries).toHaveLength(1);
    expect(state.libraries[0]).toMatchObject({ name: 'Não classificados', isSystem: true, type: 'MIXED' });
    expect(state.locations).toHaveLength(1);
    expect(state.folders).toEqual([{ libraryId: 'sys', storageLocationId: 'loc1', relativePath: SYSTEM_FOLDER }]);
    expect(SYSTEM_FOLDER.startsWith('.')).toBe(true);
    expect((await stat(path.join(root, SYSTEM_FOLDER))).isDirectory()).toBe(true);
    expect(state.locks.length).toBeGreaterThanOrEqual(2);
    expect(state.access.map((a) => a.roleId)).toEqual(['admin', 'user']);
  });

  it('reutiliza o local existente sem tocar no conteúdo da raiz já usada', async () => {
    await writeFile(path.join(root, 'filme.mp4'), 'x');
    const state = fakeDb([{ id: 'loc0', name: 'Disco', path: root, filesystemId: null }]);
    await ensureSystemLibrary(state.db, new PathGuard([root]), []);
    expect(state.locations).toHaveLength(1);
    expect(state.folders[0]!.storageLocationId).toBe('loc0');
    expect((await readdir(root)).sort()).toEqual([SYSTEM_FOLDER, 'filme.mp4'].sort());
  });

  it('com o local offline cria só a biblioteca e completa a pasta depois', async () => {
    const disk = path.join(root, 'disco');
    const state = fakeDb([{ id: 'loc0', name: 'Disco', path: disk, filesystemId: null }]);
    const guard = new PathGuard([root]);
    await ensureSystemLibrary(state.db, guard, []);
    expect(state.libraries).toHaveLength(1);
    // Não cai para a raiz que contém um ponto de montagem cadastrado.
    expect(state.folders).toEqual([]);
    expect(state.locations).toHaveLength(1);
    await mkdir(disk);
    await ensureSystemLibrary(state.db, guard, []);
    expect(state.folders).toEqual([{ libraryId: 'sys', storageLocationId: 'loc0', relativePath: SYSTEM_FOLDER }]);
  });

  it('não adota um sistema de arquivos diferente do registrado', async () => {
    const state = fakeDb([{ id: 'loc0', name: 'Disco', path: root, filesystemId: 'outro-disco' }]);
    await ensureSystemLibrary(state.db, new PathGuard([root]), []);
    expect(state.folders).toEqual([]);
  });

  it('um arquivo no lugar da pasta reservada é preservado', async () => {
    await writeFile(path.join(root, SYSTEM_FOLDER), 'dados');
    const state = fakeDb();
    await ensureSystemLibrary(state.db, new PathGuard([root]), []);
    expect(state.folders).toEqual([]);
    expect((await stat(path.join(root, SYSTEM_FOLDER))).size).toBe(5);
  });
});

describe('acesso à biblioteca de sistema', () => {
  const run = async (had: boolean, has: boolean) => {
    const calls: string[] = [];
    await syncSystemAccess(
      {
        library: { findFirst: async () => ({ id: 'sys' }) },
        libraryAccess: {
          createMany: async () => void calls.push('grant'),
          deleteMany: async () => void calls.push('revoke'),
        },
      } as never,
      'r',
      had,
      has,
    );
    return calls;
  };

  it('acompanha apenas a mudança de media.upload', async () => {
    expect(await run(false, true)).toEqual(['grant']);
    expect(await run(true, false)).toEqual(['revoke']);
    expect(await run(true, true)).toEqual([]);
    expect(await run(false, false)).toEqual([]);
  });
});

describe('pastas reservadas', () => {
  const db = (others: { relativePath: string }[] = []) =>
    ({
      $executeRaw: async () => 0,
      libraryFolder: { findMany: async () => others.map((o) => ({ storageLocationId: 'a', ...o })) },
    }) as never;
  const folder = (relativePath: string) => ({ storageLocationId: 'a', relativePath });

  it.each(['.nexora-unclassified', '.NEXORA-Unclassified/x', 'filmes/.nexora-libraries/y'])(
    'recusa %s para bibliotecas do usuário',
    async (relativePath) => {
      await expect(assertNoOverlap(db(), [folder(relativePath)])).rejects.toMatchObject({
        code: 'LIBRARY_FOLDER_RESERVED',
      });
    },
  );

  it('mantém a pasta reservada que a própria biblioteca já possui', async () => {
    const own = folder('.nexora-libraries/abc');
    await expect(assertNoOverlap(db(), [own], 'abc', [own])).resolves.toBeUndefined();
  });

  it('pastas reservadas, de sistema ou gerenciadas, não bloqueiam quem usa a raiz', async () => {
    const hidden = db([{ relativePath: '.nexora-unclassified' }, { relativePath: '.nexora-libraries/abc' }]);
    await expect(assertNoOverlap(hidden, [folder('')])).resolves.toBeUndefined();
    const own = folder('.nexora-libraries/abc');
    await expect(assertNoOverlap(db([{ relativePath: '' }]), [own], 'abc', [own])).resolves.toBeUndefined();
    await expect(assertNoOverlap(db([{ relativePath: 'filmes' }]), [folder('')])).rejects.toMatchObject({
      code: 'LIBRARY_FOLDER_OVERLAP',
    });
  });
});
