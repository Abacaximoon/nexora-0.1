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

interface Art {
  type: string;
  mediaItemId?: string;
  episodeId?: string;
  localPath: string;
  remoteUrl: null;
}

/** Linha de arte com o arquivo correspondente no cache sintético. */
async function stored(owner: { mediaItemId: string } | { episodeId: string }, type: string): Promise<Art> {
  const localPath = `thumbnails/${type}.jpg`;
  await mkdir(path.join(dir, 'cache', 'thumbnails'), { recursive: true });
  await writeFile(path.join(dir, 'cache', localPath), 'jpeg');
  return { ...owner, type, localPath, remoteUrl: null };
}

function setup(known: Record<string, unknown>, candidates: unknown[] = [], art: Art[] = []) {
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
    artwork: {
      findMany: vi.fn(async ({ where }: { where: { mediaItemId?: string; episodeId?: string; type: { in: string[] } } }) =>
        art.filter(
          (row) =>
            row.mediaItemId === where.mediaItemId &&
            row.episodeId === where.episodeId &&
            where.type.in.includes(row.type),
        ),
      ),
    },
    processingJob: {
      create: vi.fn(async ({ data }: { data: { type: string; targetId: string; payload: unknown } }) => ({
        id: 'j',
        ...data,
      })),
      update: vi.fn(),
      findFirst: vi.fn(async (): Promise<object | null> => null),
    },
    $executeRaw: vi.fn(),
    $transaction: async (run: (tx: unknown) => unknown) => run(db),
  };
  const queue = { add: vi.fn(async () => undefined) };
  const context = { prisma: db, queue, guard: new PathGuard([dir]), env: { ffprobePath: 'ffprobe', cacheDir: path.join(dir, 'cache') } };
  return { db, queue, run: () => scanLibrary(context as never, 'origem', async () => undefined) };
}

/** Arquivo já indexado e sem mudanças (8 bytes = "conteudo"). */
const indexed = (modifiedAt: Date, extra: object = {}) => ({
  id: 'f',
  bytes: 8n,
  modifiedAt,
  probe: { video: { width: 1, height: 1 }, audio: [], subtitles: [], chapters: [] },
  availability: 'AVAILABLE',
  version: {
    id: 'v',
    mediaItemId: 'm',
    episodeId: null,
    mediaItem: { libraryId: 'origem' },
    subtitleTracks: [],
  },
  ...extra,
});

const thumbnails = (db: ReturnType<typeof setup>['db']) =>
  db.processingJob.create.mock.calls.map(([args]) => args.data);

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
        version: { mediaItemId: 'm', episode: null, mediaItem: { sortTitle: 'filme', year: 2025, externalMetadata: [] } },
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

describe('miniaturas no scan', () => {
  it('completa o acervo já indexado que ainda não tem arte', async () => {
    const modifiedAt = await video('antigo.mp4');
    const { db, queue, run } = setup({ 'lib/antigo.mp4': indexed(modifiedAt) });
    await expect(run()).resolves.toMatchObject({ skipped: 1 });
    expect(thumbnails(db)).toMatchObject([
      { type: 'THUMBNAIL', targetId: 'f', payload: { fileId: 'f', force: false } },
    ]);
    expect(queue.add).toHaveBeenCalledTimes(1);
  });

  it('arte completa em disco não enfileira; com o cache apagado, enfileira de novo', async () => {
    const modifiedAt = await video('antigo.mp4');
    const art = [await stored({ mediaItemId: 'm' }, 'BACKDROP'), await stored({ mediaItemId: 'm' }, 'POSTER')];
    const { db, queue, run } = setup({ 'lib/antigo.mp4': indexed(modifiedAt) }, [], art);
    await run();
    expect(queue.add).not.toHaveBeenCalled();
    await rm(path.join(dir, 'cache'), { recursive: true, force: true });
    await run();
    expect(thumbnails(db)).toMatchObject([{ targetId: 'f', payload: { force: false } }]);
  });

  it.each(['POSTER', 'BACKDROP'])('episódio com miniatura, mas série sem %s, enfileira', async (absent) => {
    const modifiedAt = await video('antigo.mp4');
    const version = {
      id: 'v',
      mediaItemId: null,
      episodeId: 'e',
      mediaItem: null,
      episode: { season: { seriesId: 's' } },
      subtitleTracks: [],
    };
    const known = { 'lib/antigo.mp4': indexed(modifiedAt, { version }) };
    const complete = [
      await stored({ episodeId: 'e' }, 'THUMBNAIL'),
      await stored({ mediaItemId: 's' }, 'BACKDROP'),
      await stored({ mediaItemId: 's' }, 'POSTER'),
    ];
    const whole = setup(known, [], complete);
    await whole.run();
    expect(whole.queue.add).not.toHaveBeenCalled();
    const partial = setup(known, [], complete.filter((row) => row.type !== absent));
    await partial.run();
    expect(partial.queue.add).toHaveBeenCalledTimes(1);
  });

  const failure = (extra: object = {}) => ({
    status: 'FAILED',
    result: { generated: [], failed: ['media:POSTER'] },
    createdAt: new Date(),
    finishedAt: new Date(),
    ...extra,
  });

  it.each([
    ['falha de extração recente', failure(), 0],
    ['falha sem failed', failure({ result: null }), 1],
    ['job posterior concluído', failure({ status: 'COMPLETED', result: null }), 1],
    ['falha antiga', failure({ createdAt: new Date(0), finishedAt: new Date(0) }), 1],
  ])('backfill com %s', async (_label, latest, queued) => {
    const modifiedAt = await video('antigo.mp4');
    const { db, queue, run } = setup({ 'lib/antigo.mp4': indexed(modifiedAt) });
    db.processingJob.findFirst.mockResolvedValue(latest);
    await expect(run()).resolves.toMatchObject({ skipped: 1, failed: 0 });
    expect(queue.add).toHaveBeenCalledTimes(queued);
  });

  it('fila indisponível não derruba o scan', async () => {
    const modifiedAt = await video('antigo.mp4');
    const { queue, run } = setup({ 'lib/antigo.mp4': indexed(modifiedAt) });
    queue.add.mockRejectedValue(new Error('redis fora'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await expect(run()).resolves.toMatchObject({ skipped: 1, failed: 0 });
    expect(log.mock.calls.join()).toContain('Miniatura não enfileirada');
    log.mockRestore();
  });
});
