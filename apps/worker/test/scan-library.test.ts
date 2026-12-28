import { PathGuard } from '@nexora/media';
import { mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanLibrary } from '../src/scan-library';

vi.mock('@nexora/media', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nexora/media')>()),
  probeMedia: vi.fn(async () => ({ video: { width: 1, height: 1 }, audio: [], subtitles: [], chapters: [] })),
}));

/** Arquivos sintéticos em diretório temporário; banco simulado em memória. */
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'nexora-scan-'));
  await mkdir(path.join(dir, 'lib'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function video(name: string, content = 'conteudo') {
  const file = path.join(dir, 'lib', name);
  await writeFile(file, content);
  await utimes(file, new Date(0), new Date(0));
  return (await stat(file)).mtime;
}

function setup(known: Record<string, unknown>, candidates: unknown[] = []) {
  const db = {
    library: {
      findUnique: async () => ({
        id: 'origem',
        type: 'MOVIE',
        folders: [
          {
            storageLocationId: 's',
            relativePath: 'lib',
            storageLocation: { id: 's', name: 'local', path: dir, filesystemId: null },
          },
        ],
      }),
    },
    mediaFile: {
      findUnique: vi.fn(async ({ where }: { where: { storageLocationId_relativePath: { relativePath: string } } }) =>
        known[where.storageLocationId_relativePath.relativePath] ?? null,
      ),
      findMany: vi.fn(async ({ where }: { where: { bytes?: bigint } }) => (where.bytes ? candidates : [])),
      update: vi.fn(),
    },
    inboxFile: {
      findUnique: async () => null,
      upsert: vi.fn(async (_args: { create: Record<string, unknown> }) => ({})),
    },
    $executeRaw: vi.fn(),
    $transaction: async (run: (tx: unknown) => unknown) => run(db),
  };
  const context = { prisma: db, guard: new PathGuard([dir]), env: { ffprobePath: 'ffprobe' } };
  return { db, run: () => scanLibrary(context as never, 'origem', async () => undefined) };
}

describe('scan', () => {
  it('não reimporta nem devolve obra movida para outra biblioteca', async () => {
    const modifiedAt = await video('movido.mp4');
    await writeFile(path.join(dir, 'lib', 'movido.mka'), 'audio');
    const { db, run } = setup({
      'lib/movido.mp4': {
        id: 'f',
        bytes: 8n,
        modifiedAt,
        probe: {},
        availability: 'AVAILABLE',
        version: { mediaItemId: 'm', mediaItem: { libraryId: 'destino' }, subtitleTracks: [] },
      },
    });
    await expect(run()).resolves.toMatchObject({ indexed: 0, inbox: 0, skipped: 1, externalAudio: 1 });
    // Disponibilidade pela pasta (sem filtrar por biblioteca) e pelas obras que estão fora dela.
    const wheres = db.mediaFile.findMany.mock.calls.map(([args]) => args.where);
    expect(wheres).toContainEqual({ storageLocationId: 's', relativePath: { startsWith: 'lib/' } });
    expect(wheres).toContainEqual(expect.objectContaining({ NOT: expect.anything(), version: expect.anything() }));
    expect((await readdir(path.join(dir, 'lib'))).sort()).toEqual(['movido.mka', 'movido.mp4']);
  });

  it('cópia idêntica da mesma obra vai para revisão em vez de virar outra versão', async () => {
    const modifiedAt = await video('Filme (2025).mp4');
    await video('antigo.mp4');
    const { db, run } = setup({}, [
      {
        id: 'f',
        storageLocationId: 's',
        relativePath: 'lib/antigo.mp4',
        checksum: null,
        modifiedAt,
        storageLocation: { path: dir },
        version: { mediaItemId: 'm', episode: null, mediaItem: { sortTitle: 'filme', year: 2025 } },
      },
    ]);
    // O hash "gravado" pelo catálogo simulado passa a valer na consulta seguinte.
    db.mediaFile.update.mockImplementation(async ({ data }: { data: object }) => {
      const rows = await db.mediaFile.findMany({ where: { bytes: 8n } });
      Object.assign(rows[0] as object, data);
    });
    await rm(path.join(dir, 'lib', 'antigo.mp4'));
    await mkdir(path.join(dir, 'fora'));
    await writeFile(path.join(dir, 'fora', 'antigo.mp4'), 'conteudo');
    const [row] = (await db.mediaFile.findMany({ where: { bytes: 8n } })) as { relativePath: string }[];
    row!.relativePath = 'fora/antigo.mp4';

    await expect(run()).resolves.toMatchObject({ indexed: 0, inbox: 1 });
    expect(db.inboxFile.upsert.mock.calls[0]![0].create).toMatchObject({
      mediaItemId: 'm',
      status: 'NEEDS_REVIEW',
      suggestion: { conflict: 'DUPLICATE' },
    });
  });
});
