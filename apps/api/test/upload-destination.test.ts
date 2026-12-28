import 'reflect-metadata';
import { ensureUploadDirs } from '@nexora/catalog';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UploadsService } from '../src/uploads/uploads.service';

const LIB = '11111111-1111-4111-8111-111111111111';
const DEFAULT = '22222222-2222-4222-8222-222222222222';
const SYSTEM = '33333333-3333-4333-8333-333333333333';

const user = (preferences: object = {}) =>
  ({
    id: 'u',
    role: { id: 'r', name: 'User' },
    permissions: ['media.upload'],
    preferences: { defaultLibraryId: null, duplicatePolicy: 'REVIEW', ...preferences },
  }) as never;

const headers = (metadata: Record<string, string>) => ({
  'upload-length': '10',
  'upload-metadata': Object.entries({ filename: 'a.mp4', ...metadata })
    .map(([k, v]) => `${k} ${Buffer.from(v).toString('base64')}`)
    .join(','),
});

describe('destino e política de duplicados no POST', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'nexora-dest-'));
    await ensureUploadDirs(dir);
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  function setup({ visible = [LIB, DEFAULT, SYSTEM], system = SYSTEM as string | null } = {}) {
    const create = vi.fn(async (_args: { data: Record<string, unknown> }) => ({}));
    const prisma = {
      library: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          visible.includes(where.id) ? { id: where.id } : null,
      },
      uploadSession: { create },
    };
    const destinations = {
      systemLibraryId: vi.fn(async () => system),
      prepare: vi.fn(async () => undefined),
    };
    const uploads = new UploadsService(
      prisma as never,
      {} as never,
      {} as never,
      { uploadsDir: dir, uploadReserveBytes: 0, uploadExpiryDays: 1, maxUploadBytes: 1000 } as never,
      destinations as never,
    );
    Object.assign(uploads, { freeBytes: async () => 1_000_000 });
    const post = async (metadata: Record<string, string> = {}, actor = user()) => {
      await uploads.create(headers(metadata), actor);
      return create.mock.lastCall![0].data;
    };
    return { post, create, destinations };
  }

  it('sem destino e sem modo usa o padrão do usuário em modo auto', async () => {
    const { post, destinations } = setup();
    await expect(post({}, user({ defaultLibraryId: DEFAULT }))).resolves.toMatchObject({
      libraryId: DEFAULT,
      mode: 'AUTO',
    });
    expect(destinations.prepare).toHaveBeenCalledWith(DEFAULT, 10);
  });

  it('padrão sem acesso cai no sistema', async () => {
    const { post } = setup({ visible: [SYSTEM] });
    await expect(post({}, user({ defaultLibraryId: DEFAULT }))).resolves.toMatchObject({ libraryId: SYSTEM });
  });

  it('mode=auto explícito sem biblioteca também é resolvido', async () => {
    await expect(setup().post({ mode: 'auto' })).resolves.toMatchObject({ libraryId: SYSTEM, mode: 'AUTO' });
  });

  it('sem nenhum destino autorizado mantém a caixa de entrada; auto explícito é recusado', async () => {
    const { post } = setup({ visible: [] });
    await expect(post()).resolves.toMatchObject({ libraryId: null, mode: 'INBOX' });
    await expect(post({ mode: 'auto' })).rejects.toMatchObject({ code: 'LIBRARY_REQUIRED' });
  });

  it('mode=inbox explícito não escolhe biblioteca', async () => {
    const { post, destinations } = setup();
    await expect(post({ mode: 'inbox' }, user({ defaultLibraryId: DEFAULT }))).resolves.toMatchObject({
      libraryId: null,
      mode: 'INBOX',
    });
    expect(destinations.systemLibraryId).not.toHaveBeenCalled();
    expect(destinations.prepare).not.toHaveBeenCalled();
  });

  it.each([LIB, 'nao-e-uuid'])('destino explícito sem acesso (%s) nunca é redirecionado', async (libraryId) => {
    const { post, create, destinations } = setup({ visible: [SYSTEM] });
    await expect(post({ libraryId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(create).not.toHaveBeenCalled();
    expect(destinations.systemLibraryId).not.toHaveBeenCalled();
  });

  it('grava a política de duplicados nos metadados da sessão', async () => {
    const { post } = setup();
    await expect(post({}, user({ duplicatePolicy: 'SKIP' }))).resolves.toMatchObject({
      metadata: { duplicatePolicy: 'SKIP' },
    });
    await expect(
      post({ duplicatePolicy: 'REVIEW', fingerprint: 'f' }, user({ duplicatePolicy: 'SKIP' })),
    ).resolves.toMatchObject({ metadata: { duplicatePolicy: 'REVIEW', fingerprint: 'f' } });
    await expect(post({ duplicatePolicy: 'x' })).rejects.toMatchObject({ code: 'INVALID_METADATA' });
  });
});

describe('envios retomados e DTO', () => {
  const row = (extra: object = {}) => ({
    id: 'id',
    userId: 'u',
    status: 'COMPLETED',
    libraryId: LIB,
    library: { name: 'L' },
    inboxFile: null,
    totalBytes: 10n,
    receivedBytes: 10n,
    mode: 'AUTO',
    fileName: 'a.mp4',
    mimeType: null,
    error: null,
    metadata: null,
    finalPath: 'x',
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
    completedAt: null,
    ...extra,
  });
  const service = (data: object, visible: boolean) =>
    new UploadsService(
      {
        uploadSession: { findUnique: async () => data, update: async () => ({}) },
        library: { findFirst: async () => (visible ? { id: LIB } : null) },
      } as never,
      {} as never,
      {} as never,
      { uploadsDir: '.' } as never,
      {} as never,
    );
  const request = {
    headers: { 'content-type': 'application/offset+octet-stream', 'upload-offset': '0', 'content-length': '10' },
  } as never;

  it('HEAD, PATCH e reprocessamento exigem acesso atual à biblioteca', async () => {
    const uploads = service(row({ status: 'FAILED' }), false);
    await expect(uploads.head('id', user())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(uploads.append('id', user(), request, {} as never)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(uploads.reprocess('id', user())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service(row(), true).head('id', user())).resolves.toEqual({ offset: 10, length: 10 });
  });

  it.each([
    [null, false],
    [{ duplicate: true }, true],
    [{ duplicate: 'true' }, false],
  ])('metadata %j resulta em duplicate=%s', async (metadata, duplicate) => {
    await expect(service(row({ metadata }), true).get('id', user())).resolves.toMatchObject({ duplicate });
  });
});
