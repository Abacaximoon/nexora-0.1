/** Arquivos parados na Caixa de entrada só porque o nome não era reconhecido. */
import { registerMedia } from '@nexora/catalog';
import { PathGuard } from '@nexora/media';
import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanLibrary } from '../src/scan-library';

vi.mock('@nexora/media', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nexora/media')>()),
  probeMedia: vi.fn(async () => ({ video: { width: 1, height: 1 }, audio: [], subtitles: [], chapters: [] })),
}));
vi.mock('@nexora/catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nexora/catalog')>()),
  enqueueArtworkJob: vi.fn(),
  enqueueAutoMetadata: vi.fn(),
  registerMedia: vi.fn(async () => ({ mediaItemId: 'm', episodeId: 'e', versionId: 'v', fileId: 'novo' })),
}));

/** Arquivos sintéticos em diretório temporário; banco simulado em memória. */
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'nexora-scan-inbox-'));
  await mkdir(path.join(dir, 'lib'));
  vi.mocked(registerMedia).mockClear();
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const waiting = (extra: object = {}) => ({
  id: 'i',
  status: 'NEEDS_REVIEW',
  bytes: 8n,
  error: null,
  mediaItemId: null,
  uploadSessionId: null,
  suggestion: {},
  updatedAt: new Date(0),
  ...extra,
});

async function scan(name: string, previous: ReturnType<typeof waiting>, current: object = previous) {
  const file = path.join(dir, 'lib', name);
  await writeFile(file, 'conteudo');
  await utimes(file, new Date(0), new Date(0));
  await stat(file);
  const db = {
    library: {
      findUnique: async () => ({
        id: 'l',
        type: 'MIXED',
        folders: [
          {
            storageLocationId: 's',
            relativePath: 'lib',
            storageLocation: { id: 's', name: 'local', path: dir, filesystemId: null },
          },
        ],
      }),
    },
    mediaFile: { findUnique: async () => null, findMany: async () => [], update: vi.fn() },
    inboxFile: {
      findUnique: async ({ where }: { where: { id?: string } }) => (where.id ? current : previous),
      updateMany: vi.fn(async (_args: { data: object }) => ({ count: 1 })),
      upsert: vi.fn(),
    },
    $executeRaw: vi.fn(),
    $transaction: async (run: (tx: unknown) => unknown) => run(db),
  };
  const context = {
    prisma: db,
    queue: {},
    metadataQueue: {},
    guard: new PathGuard([dir]),
    env: { ffprobePath: 'ffprobe', cacheDir: path.join(dir, 'cache') },
  };
  const result = await scanLibrary(context as never, 'l', async () => undefined);
  return { db, result };
}

describe('reavaliação da Caixa de entrada', () => {
  it('nome que agora é reconhecido como episódio entra no catálogo', async () => {
    const { db, result } = await scan('Série Sintética S01E02.mp4', waiting());
    expect(result).toMatchObject({ indexed: 1, inbox: 0 });
    expect(vi.mocked(registerMedia).mock.calls[0]![2]).toMatchObject({ kind: 'episode', season: 1, episode: 2 });
    expect(db.inboxFile.updateMany.mock.calls[0]![0].data).toMatchObject({ status: 'IMPORTED', mediaItemId: 'm' });
  });

  it.each([
    ['com erro registrado', waiting({ error: 'Arquivo ilegível.' })],
    ['ligado a uma obra', waiting({ mediaItemId: 'x' })],
    ['corrigido pelo usuário', waiting({ suggestion: { userEdits: { title: 'Outro' } } })],
    ['vindo de um envio', waiting({ uploadSessionId: 'u' })],
    ['ignorado', waiting({ status: 'IGNORED', updatedAt: new Date() })],
  ])('item %s continua como está', async (_label, previous) => {
    const { db, result } = await scan('Série Sintética S01E02.mp4', previous);
    expect(result).toMatchObject({ indexed: 0, skipped: 1 });
    expect(registerMedia).not.toHaveBeenCalled();
    expect(db.inboxFile.upsert).not.toHaveBeenCalled();
  });

  it('nome que não é de episódio continua aguardando', async () => {
    const { result } = await scan('Gravação sintética.mp4', waiting());
    expect(result).toMatchObject({ indexed: 0, skipped: 1 });
    expect(registerMedia).not.toHaveBeenCalled();
  });

  it('mexido pelo usuário durante a análise: a decisão dele vale', async () => {
    const changed = waiting({ status: 'IGNORED', updatedAt: new Date() });
    const { result } = await scan('Série Sintética S01E02.mp4', waiting(), changed);
    expect(result).toMatchObject({ indexed: 0, skipped: 1 });
    expect(registerMedia).not.toHaveBeenCalled();
  });
});
