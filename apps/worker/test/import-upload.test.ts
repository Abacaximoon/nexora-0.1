import { DuplicateError, importIntoLibrary, type ImportRequest } from '@nexora/catalog';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importUpload } from '../src/import-upload';

vi.mock('@nexora/media', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nexora/media')>()),
  probeMedia: vi.fn(async () => ({ video: { width: 1, height: 1 }, audio: [], subtitles: [], chapters: [] })),
}));
vi.mock('@nexora/catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nexora/catalog')>()),
  importIntoLibrary: vi.fn(),
}));

const imported = vi.mocked(importIntoLibrary);
let dir: string;
let source: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'nexora-import-'));
  await mkdir(path.join(dir, '.incoming'));
  source = path.join(dir, '.incoming', 'u.bin');
  await writeFile(source, 'x');
  imported.mockReset();
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const exists = () =>
  stat(source).then(
    () => true,
    () => false,
  );

function setup(upload: Record<string, unknown> = {}, access = true) {
  const row = {
    id: 'u',
    userId: 'me',
    status: 'PROCESSING',
    mode: 'AUTO',
    libraryId: 'l',
    library: { id: 'l', type: 'SERIES', autoOrganize: false },
    fileName: 'gravacao qualquer.mp4',
    relativePath: null,
    finalPath: '.incoming/u.bin',
    checksum: 'abc',
    totalBytes: 1n,
    completedAt: null,
    metadata: {},
    ...upload,
  };
  const db = {
    uploadSession: {
      findUnique: vi.fn(async () => row),
      update: vi.fn(),
      updateMany: vi.fn(async (_args: { data: Record<string, unknown> }) => ({ count: 1 })),
    },
    user: {
      findUnique: async () => ({
        isActive: true,
        role: {
          name: 'User',
          permissions: [{ permission: { code: 'media.upload' } }],
          libraryAccess: access ? [{ libraryId: 'l' }] : [],
        },
      }),
    },
    inboxFile: { upsert: vi.fn(async (_args: { create: Record<string, unknown> }) => ({ id: 'i' })) },
    auditLog: { create: vi.fn() },
    processingJob: {
      create: vi.fn(async ({ data }: { data: object }) => ({ id: 'j', ...data })),
      update: vi.fn(),
    },
    $transaction: async (run: (tx: unknown) => unknown) => run(db),
  };
  const queue = { add: vi.fn(async () => undefined) };
  const context = { prisma: db, queue, env: { uploadsDir: dir, ffprobePath: 'ffprobe' }, guard: {} };
  return { db, queue, run: () => importUpload(context as never, 'u', async () => undefined) };
}

/** Simula o que o catálogo faz ao achar duplicata: confirma na transação e lança. */
const duplicate = (db: unknown) =>
  imported.mockImplementation(async (_prisma, _guard, request: ImportRequest) => {
    await request.dedupe!(db as never, { mediaItemId: 'old' } as never);
    throw new DuplicateError('old');
  });

describe('importação automática', () => {
  it('importa direto mesmo sem nome reconhecível e sem autoOrganize', async () => {
    imported.mockResolvedValue({ mediaItemId: 'm', episodeId: null } as never);
    const { db, run } = setup();
    await expect(run()).resolves.toEqual({ mediaItemId: 'm', episodeId: null });
    expect(imported.mock.calls[0]![2]).toMatchObject({
      organize: false,
      identity: { kind: 'movie', title: 'gravacao qualquer' },
    });
    expect(db.inboxFile.upsert).not.toHaveBeenCalled();
  });

  it('SKIP conclui sem Inbox e apaga só o temporário próprio', async () => {
    const { db, run } = setup({ metadata: { duplicatePolicy: 'SKIP' } });
    duplicate(db);
    await expect(run()).resolves.toEqual({ duplicate: true, mediaItemId: 'old' });
    expect(db.uploadSession.updateMany.mock.calls[0]![0].data).toMatchObject({
      status: 'COMPLETED',
      finalPath: null,
      metadata: { duplicatePolicy: 'SKIP', duplicate: true, mediaItemId: 'old' },
    });
    expect(db.inboxFile.upsert).not.toHaveBeenCalled();
    expect(await exists()).toBe(false);
  });

  it('REVIEW mantém o arquivo na caixa de entrada', async () => {
    const { db, run } = setup();
    duplicate(db);
    await expect(run()).resolves.toEqual({ inboxFileId: 'i' });
    expect(db.inboxFile.upsert.mock.calls[0]![0].create).toMatchObject({
      status: 'NEEDS_REVIEW',
      mediaItemId: 'old',
      suggestion: { conflict: 'DUPLICATE' },
    });
    expect(await exists()).toBe(true);
  });

  it('acesso revogado: não importa nem vincula à biblioteca', async () => {
    const { db, run } = setup({}, false);
    await run();
    expect(imported).not.toHaveBeenCalled();
    expect(db.inboxFile.upsert.mock.calls[0]![0].create).toMatchObject({ libraryId: null, mediaItemId: null });
    expect(await exists()).toBe(true);
  });

  it('modo INBOX explícito continua em revisão manual', async () => {
    const { db, run } = setup({ mode: 'INBOX' });
    await run();
    expect(imported).not.toHaveBeenCalled();
    expect(db.inboxFile.upsert).toHaveBeenCalled();
  });

  it('importação concluída enfileira a miniatura do arquivo, sem forçar', async () => {
    imported.mockResolvedValue({ mediaItemId: 'm', episodeId: null, fileId: 'f' } as never);
    const { db, queue, run } = setup();
    await run();
    expect(db.processingJob.create.mock.calls[0]![0].data).toMatchObject({
      type: 'THUMBNAIL',
      targetId: 'f',
      payload: { fileId: 'f', force: false },
    });
    expect(queue.add).toHaveBeenCalledTimes(1);
  });

  it('fila fora do ar não muda o resultado do envio', async () => {
    imported.mockResolvedValue({ mediaItemId: 'm', episodeId: null, fileId: 'f' } as never);
    const { queue, run } = setup();
    queue.add.mockRejectedValue(new Error('redis fora'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await expect(run()).resolves.toEqual({ mediaItemId: 'm', episodeId: null });
    expect(log.mock.calls.join()).toContain('Miniatura não enfileirada');
    log.mockRestore();
  });

  it('duplicata e revisão manual não geram miniatura', async () => {
    // A ordem importa: o descarte da duplicata apaga o temporário compartilhado.
    const manual = setup({ mode: 'INBOX' });
    await manual.run();
    const skipped = setup({ metadata: { duplicatePolicy: 'SKIP' } });
    duplicate(skipped.db);
    await skipped.run();
    expect(manual.queue.add).not.toHaveBeenCalled();
    expect(skipped.queue.add).not.toHaveBeenCalled();
  });

  it('retomada após concluir remove o temporário remanescente', async () => {
    const { run } = setup({ status: 'COMPLETED', finalPath: null });
    await expect(run()).resolves.toEqual({ skipped: 'COMPLETED' });
    expect(await exists()).toBe(false);
  });
});
