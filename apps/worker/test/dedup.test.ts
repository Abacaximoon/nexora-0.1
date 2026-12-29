import { DuplicateError, importIntoLibrary } from '@nexora/catalog';
import { computeSha256, PathGuard } from '@nexora/media';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Arquivos sintéticos em diretório temporário; banco simulado em memória. */
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'nexora-dedup-'));
  await mkdir(path.join(dir, 'lib'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function setup(options: { visibleAfter: number; storedChecksum: boolean }) {
  const source = path.join(dir, 'incoming.bin');
  const existing = path.join(dir, 'lib', 'existente.mp4');
  await writeFile(source, 'conteudo');
  await writeFile(existing, 'conteudo');
  const checksum = await computeSha256(source);
  const row = {
    id: 'f1',
    storageLocationId: 's',
    relativePath: 'lib/existente.mp4',
    bytes: 8n,
    checksum: options.storedChecksum ? checksum : null,
    modifiedAt: (await stat(existing)).mtime,
    storageLocation: { path: dir },
    version: { mediaItemId: 'm1', episode: null, mediaItem: { sortTitle: 'x', year: null, externalMetadata: [] } },
  };
  let transactions = 0;
  const mediaFile = {
    findMany: vi.fn(async () => (transactions >= options.visibleAfter ? [row] : [])),
    findUnique: vi.fn(async () => null),
    update: vi.fn(async ({ data }: { data: object }) => Object.assign(row, data)),
  };
  const db = {
    mediaFile,
    inboxFile: { deleteMany: vi.fn() },
    libraryFolder: {
      findMany: async () => [
        { storageLocationId: 's', relativePath: 'lib', storageLocation: { id: 's', path: dir, filesystemId: null } },
      ],
    },
    $executeRaw: vi.fn(),
    $transaction: async (run: (tx: unknown) => unknown) => {
      transactions += 1;
      return run(db);
    },
  };
  const request = {
    source,
    libraryId: 'l',
    identity: { kind: 'movie' as const, mediaType: 'MOVIE' as const, title: 'Novo', year: null },
    probe: { video: { width: 640, height: 360, hdrFormat: null } } as never,
    originalFilename: 'novo.mp4',
    organize: false,
    checksum,
    dedupe: vi.fn(async () => undefined),
  };
  return { db, request, source, row, checksum };
}

const libraryFiles = async () =>
  (await readdir(path.join(dir, 'lib'), { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);

describe('duplicata por biblioteca', () => {
  it('detecta antes de copiar, inclusive arquivo indexado pelo scan sem hash', async () => {
    const { db, request, source, row, checksum } = await setup({ visibleAfter: 0, storedChecksum: false });
    const error = await importIntoLibrary(db as never, new PathGuard([dir]), request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DuplicateError);
    expect((error as DuplicateError).mediaItemId).toBe('m1');
    expect(row.checksum).toBe(checksum);
    expect(request.dedupe).toHaveBeenCalledTimes(1);
    expect(await libraryFiles()).toEqual(['existente.mp4']);
    await expect(readFile(source, 'utf8')).resolves.toBe('conteudo');
  });

  it('envio simultâneo: desfaz só a cópia própria e mantém a origem', async () => {
    const { db, request, source } = await setup({ visibleAfter: 2, storedChecksum: true });
    await expect(importIntoLibrary(db as never, new PathGuard([dir]), request)).rejects.toBeInstanceOf(DuplicateError);
    expect(await libraryFiles()).toEqual(['existente.mp4']);
    await expect(readFile(source, 'utf8')).resolves.toBe('conteudo');
  });
});
