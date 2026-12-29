import { enqueueArtworkJob, recentArtworkFailure, registerMedia, versionNeedsArtwork } from '@nexora/catalog';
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
  versionNeedsArtwork: vi.fn(async () => false),
  recentArtworkFailure: vi.fn(async () => false),
  registerMedia: vi.fn(async () => ({ mediaItemId: 'm', episodeId: null, versionId: 'v', fileId: 'novo' })),
  writeTechnicalData: vi.fn(),
  refreshPreferred: vi.fn(),
  recalculateAvailability: vi.fn(),
}));

/** Arquivo sintético em diretório temporário; banco simulado em memória. */
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'nexora-scan-art-'));
  await mkdir(path.join(dir, 'lib'));
  vi.mocked(enqueueArtworkJob).mockReset();
  vi.mocked(versionNeedsArtwork).mockReset().mockResolvedValue(false);
  vi.mocked(recentArtworkFailure).mockReset().mockResolvedValue(false);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function video() {
  const file = path.join(dir, 'lib', 'Filme (2025).mp4');
  await writeFile(file, 'conteudo');
  await utimes(file, new Date(0), new Date(0));
  return (await stat(file)).mtime;
}

async function scan(known: object | null) {
  const db = {
    library: {
      findUnique: async () => ({
        id: 'l',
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
    mediaFile: { findUnique: async () => known, findMany: async () => [], update: vi.fn() },
    inboxFile: { findUnique: async () => null, updateMany: vi.fn() },
    $executeRaw: vi.fn(),
    $transaction: async (run: (tx: unknown) => unknown) => run(db),
  };
  const context = { prisma: db, queue: {}, guard: new PathGuard([dir]), env: { ffprobePath: 'ffprobe', cacheDir: path.join(dir, 'cache') } };
  await scanLibrary(context as never, 'l', async () => undefined);
  return vi.mocked(enqueueArtworkJob).mock.calls.map((call) => call.slice(2));
}

const indexed = (modifiedAt: Date, extra: object = {}) => ({
  id: 'f',
  bytes: 8n,
  modifiedAt,
  probe: {},
  availability: 'AVAILABLE',
  version: { id: 'v', mediaItemId: 'm', episodeId: null, mediaItem: { libraryId: 'l' }, subtitleTracks: [] },
  ...extra,
});

describe('scan enfileira miniaturas', () => {
  it('arquivo novo indexado', async () => {
    await video();
    await expect(scan(null)).resolves.toEqual([['novo', false]]);
    expect(registerMedia).toHaveBeenCalled();
  });

  it('conteúdo alterado refaz a arte', async () => {
    const modifiedAt = await video();
    await expect(scan(indexed(modifiedAt, { bytes: 3n }))).resolves.toEqual([['f', true]]);
  });

  it('arquivo que voltou, com o mesmo conteúdo, só gera o que faltar', async () => {
    const modifiedAt = await video();
    const restored = indexed(modifiedAt, { availability: 'UNAVAILABLE' });
    await expect(scan(restored)).resolves.toEqual([]);
    vi.mocked(versionNeedsArtwork).mockResolvedValue(true);
    await expect(scan(restored)).resolves.toEqual([['f', false]]);
  });

  it('falha recente suspende o backfill, mas não o conteúdo alterado', async () => {
    const modifiedAt = await video();
    vi.mocked(versionNeedsArtwork).mockResolvedValue(true);
    vi.mocked(recentArtworkFailure).mockResolvedValue(true);
    await expect(scan(indexed(modifiedAt))).resolves.toEqual([]);
    await expect(scan(indexed(modifiedAt, { availability: 'UNAVAILABLE' }))).resolves.toEqual([]);
    expect(recentArtworkFailure).toHaveBeenCalledWith(expect.anything(), 'f');
    await expect(scan(indexed(modifiedAt, { bytes: 3n }))).resolves.toEqual([['f', true]]);
  });

  it('inalterado e com arte não enfileira nada', async () => {
    const modifiedAt = await video();
    await expect(scan(indexed(modifiedAt))).resolves.toEqual([]);
    expect(versionNeedsArtwork).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      path.join(dir, 'cache'),
      expect.any(Map),
    );
  });
});
