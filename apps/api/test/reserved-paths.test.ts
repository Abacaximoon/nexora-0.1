import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupService } from '../src/setup/setup.service';
import { StorageService } from '../src/storage/storage.service';

const RESERVED = { code: 'STORAGE_PATH_RESERVED' };

describe('pastas reservadas como local de armazenamento ou pasta de biblioteca', () => {
  let base: string;
  let root: string;
  const prisma = { storageLocation: { findFirst: vi.fn(), create: vi.fn() } };

  const dir = async (...segments: string[]) => {
    const target = path.join(root, ...segments);
    await mkdir(target, { recursive: true });
    return target;
  };
  /** Junction no Windows (não exige privilégio); link de diretório no Linux. */
  const alias = async (target: string, name: string) => {
    const link = path.join(root, name);
    await symlink(target, link, 'junction');
    return link;
  };
  const storage = (...roots: string[]) =>
    new StorageService(prisma as never, { record: vi.fn() } as never, { mediaRoots: roots } as never);

  beforeEach(async () => {
    base = await mkdtemp(path.join(tmpdir(), 'nexora-res-'));
    root = path.join(base, 'media');
    await mkdir(root);
    vi.clearAllMocks();
  });
  afterEach(() => rm(base, { recursive: true, force: true }));

  it.each([
    ['.nexora-unclassified'],
    ['.NEXORA-Unclassified'],
    ['.nexora-libraries'],
    ['.nexora-libraries', 'abc'],
    ['.nexora-unclassified', 'sub'],
    ['filmes', '.nexora-libraries', 'abc'],
  ])('recusa o local %s', async (...segments) => {
    const target = await dir(...segments);
    await expect(storage(root).validateLocationPath(target)).rejects.toMatchObject(RESERVED);
  });

  it.each([['.nexora-unclassified'], ['.nexora-libraries/abc']])(
    'recusa um alias real para %s',
    async (reserved) => {
      const link = await alias(await dir(reserved), 'atalho');
      await expect(storage(root).validateLocationPath(link)).rejects.toMatchObject(RESERVED);
    },
  );

  it('não grava nada ao recusar o cadastro e não expõe o caminho no erro', async () => {
    const error = await storage(root)
      .create('x', await dir('.nexora-unclassified'), 'u')
      .catch((e: unknown) => e);
    expect(error).toMatchObject(RESERVED);
    expect(JSON.stringify((error as { details?: unknown }).details ?? null)).not.toContain('nexora-res-');
    expect(prisma.storageLocation.create).not.toHaveBeenCalled();
  });

  it('o setup recusa o local reservado antes de gravar', async () => {
    const database = {
      serverSetting: { findUnique: async () => null },
      user: { count: async () => 0 },
      $transaction: vi.fn(),
    };
    const setup = new SetupService(database as never, storage(root), {} as never, {} as never);
    await expect(
      setup.run(
        {
          language: 'pt-BR',
          serverName: 'Casa',
          admin: { name: 'A', email: 'a@b.co', password: `t1-${randomBytes(18).toString('base64url')}` },
          storageLocations: [{ name: 'x', path: await dir('.nexora-unclassified') }],
        },
        { ip: null, userAgent: null },
      ),
    ).rejects.toMatchObject(RESERVED);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('mantém raiz, pastas comuns, nomes parecidos e alias para pasta comum', async () => {
    const service = storage(root);
    const normal = await dir('filmes');
    const similar = [await dir('nexora-filmes'), await dir('.nexora'), await dir('.nexorafilmes')];
    for (const target of [root, normal, ...similar, await alias(normal, 'atalho')]) {
      await expect(service.validateLocationPath(target)).resolves.toMatchObject({ path: target });
    }
  });

  it('só considera o trecho abaixo da raiz permitida', async () => {
    const inside = await dir('.nexora-dados', 'media', 'filmes');
    const configured = path.dirname(inside);
    await expect(storage(configured).validateLocationPath(configured)).resolves.toBeDefined();
    await expect(storage(configured).validateLocationPath(inside)).resolves.toBeDefined();
    // Com uma raiz acima, o mesmo caminho passa por uma pasta reservada.
    await expect(storage(root, configured).validateLocationPath(inside)).rejects.toMatchObject(RESERVED);
  });

  it('recusa pasta de biblioteca que chega à reservada por um alias', async () => {
    await alias(await dir('.nexora-unclassified'), 'atalho');
    const service = storage(root);
    for (const folder of ['atalho', 'atalho/nova']) {
      await expect(service.planFolder(root, folder)).rejects.toMatchObject({ code: 'LIBRARY_FOLDER_RESERVED' });
    }
  });

  it('planeja o caminho literal gerenciado: a posse é decidida ao gravar a biblioteca', async () => {
    await dir('.nexora-libraries', 'abc');
    await expect(storage(root).planFolder(root, '.nexora-libraries/abc')).resolves.toMatchObject({
      relativePath: '.nexora-libraries/abc',
    });
  });

  it('um local legado dentro de pasta reservada continua utilizável', async () => {
    const legacy = await dir('.nexora-libraries', 'antigo');
    await mkdir(path.join(legacy, 'filmes'));
    await expect(storage(root).planFolder(legacy, 'filmes')).resolves.toMatchObject({ relativePath: 'filmes' });
    await expect(storage(root).inspectLocation(legacy)).resolves.toMatchObject({ isDirectory: true });
  });
});
