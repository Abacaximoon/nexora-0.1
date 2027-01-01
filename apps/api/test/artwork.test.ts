import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { importIntoLibrary } from '@nexora/catalog';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGuard } from '../src/auth/auth.guard';
import { InboxService } from '../src/inbox/inbox.service';
import { toMediaCard, type MediaCardRow } from '../src/libraries/mappers';
import { ArtworkController } from '../src/media/artwork.controller';
import { ArtworkService } from '../src/media/artwork.service';
import { MediaService } from '../src/media/media.service';

vi.mock('@nexora/catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nexora/catalog')>()),
  importIntoLibrary: vi.fn(),
}));

const ID = '11111111-1111-4111-8111-111111111111';
const LOCAL = 'thumbnails/22222222-2222-4222-8222-222222222222.jpg';
/** Só o cabeçalho JPEG: fixture sintética. */
const BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

const admin = { id: 'u', role: { id: 'r', name: 'Administrator' }, permissions: ['library.view'] } as never;
const viewer = { id: 'v', role: { id: 'role-v', name: 'User' }, permissions: ['library.view'] } as never;

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'nexora-art-api-'));
  await mkdir(path.join(dir, 'thumbnails'));
  await writeFile(path.join(dir, LOCAL), BYTES);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

function sink() {
  const chunks: Buffer[] = [];
  const headers: Record<string, unknown> = {};
  const response = Object.assign(
    new Writable({
      write(chunk: Buffer, _encoding, done) {
        chunks.push(chunk);
        done();
      },
    }),
    { setHeader: (name: string, value: unknown) => void (headers[name] = value) },
  );
  return { response, headers, body: () => Buffer.concat(chunks) };
}

function artworkService(row: { localPath: string | null } | null) {
  const findFirst = vi.fn(async (_args: { where: Record<string, unknown> }) => row);
  const service = new ArtworkService({ artwork: { findFirst } } as never, { cacheDir: dir } as never);
  const send = async (user = admin, method = 'GET') => {
    const target = sink();
    await service.send(ID, user, { method } as never, target.response as never);
    return target;
  };
  return { findFirst, send };
}

describe('GET /api/artwork/:id', () => {
  it('exige sessão e library.view', async () => {
    const guard = (permissions: string[] | null) =>
      new AuthGuard(
        new Reflector(),
        {
          tokenFrom: () => 't',
          resolve: async () => (permissions ? { user: { permissions } } : null),
        } as never,
        { corsOrigins: [] } as never,
      );
    const context = (cookies: object) =>
      ({
        getHandler: () => ArtworkController.prototype.image,
        getClass: () => ArtworkController,
        switchToHttp: () => ({ getRequest: () => ({ method: 'GET', headers: {}, cookies }) }),
      }) as unknown as ExecutionContext;
    await expect(guard(null).canActivate(context({}))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(guard([]).canActivate(context({ nexora_session: 't' }))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(guard(['library.view']).canActivate(context({ nexora_session: 't' }))).resolves.toBe(true);
  });

  it('envia o JPEG com cache privado e imutável', async () => {
    const { send } = artworkService({ localPath: LOCAL });
    const result = await send();
    expect(result.body()).toEqual(BYTES);
    expect(result.headers).toEqual({
      'Content-Type': 'image/jpeg',
      'Content-Length': BYTES.length,
      'Cache-Control': 'private, max-age=604800, immutable',
    });
  });

  it('HEAD devolve os cabeçalhos sem corpo', async () => {
    const result = await artworkService({ localPath: LOCAL }).send(admin, 'HEAD');
    expect(result.headers['Content-Length']).toBe(BYTES.length);
    expect(result.body()).toHaveLength(0);
    expect(result.response.writableEnded).toBe(true);
  });

  it('só procura em obras e episódios de bibliotecas visíveis ao papel', async () => {
    const { findFirst, send } = artworkService(null);
    await expect(send(viewer)).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'Arte não encontrada.' });
    const access = { library: { access: { some: { roleId: 'role-v' } } } };
    expect(findFirst.mock.calls[0]![0].where).toEqual({
      id: ID,
      localPath: { not: null },
      OR: [
        { mediaItem: access },
        { season: { series: { mediaItem: access } } },
        { episode: { season: { series: { mediaItem: access } } } },
        { person: { credits: { some: { mediaItem: access } } } },
      ],
    });
  });

  it.each([
    ['sem linha', null],
    ['sem arquivo local', { localPath: null }],
    ['traversal', { localPath: 'thumbnails/../segredo.jpg' }],
    ['absoluto', { localPath: path.resolve('/segredo.jpg') }],
    ['outra pasta', { localPath: 'outra/22222222-2222-4222-8222-222222222222.jpg' }],
    ['arquivo ausente', { localPath: 'thumbnails/33333333-3333-4333-8333-333333333333.jpg' }],
  ])('%s: 404 sem revelar caminhos', async (_label, row) => {
    const error = await artworkService(row)
      .send()
      .then(() => null, (e: Error) => e);
    expect(error).toMatchObject({ code: 'NOT_FOUND', message: 'Arte não encontrada.' });
    expect(JSON.stringify(error)).not.toContain(path.basename(dir));
  });
});

const art = (id: string, type: string, extra: object = {}) => ({
  id,
  type,
  remoteUrl: null,
  localPath: LOCAL,
  ...extra,
});

const card = (artwork: object[]) =>
  toMediaCard({
    genres: [],
    library: { name: 'x' },
    favorites: [],
    watchlist: [],
    createdAt: new Date(),
    artwork,
  } as unknown as MediaCardRow);

describe('URLs de arte na API', () => {
  it('cartões usam a rota local e preferem a arte externa', () => {
    expect(card([art('p', 'POSTER'), art('b', 'BACKDROP')])).toMatchObject({
      posterUrl: '/api/artwork/p',
      backdropUrl: '/api/artwork/b',
    });
    const remote = art('r', 'POSTER', { remoteUrl: 'https://img/p.jpg', localPath: null });
    expect(card([art('p', 'POSTER'), remote])).toMatchObject({
      posterUrl: 'https://img/p.jpg',
      backdropUrl: null,
    });
  });

  it('detalhe da série preenche capa, fundo e miniatura dos episódios', async () => {
    const episode = { id: 'e', number: 1, versions: [], artwork: [art('s', 'THUMBNAIL')], airDate: null };
    const item = {
      id: 'm',
      type: 'SERIES',
      createdAt: new Date(),
      updatedAt: new Date(),
      library: { name: 'x' },
      movie: null,
      artwork: [art('p', 'POSTER'), art('b', 'BACKDROP')],
      genres: [],
      favorites: [],
      watchlist: [],
      versions: [],
      externalMetadata: [],
      credits: [],
      series: { seasons: [{ id: 't', number: 1, artwork: [], episodes: [episode] }] },
    };
    const prisma = {
      mediaItem: { findFirst: async () => item },
      playbackProgress: { findMany: async () => [] },
    };
    const tmdb = { ready: async () => false };
    const service = new MediaService(prisma as never, {} as never, tmdb as never, tmdb as never);
    const detail = await service.detail('m', admin);
    expect(detail).toMatchObject({ posterUrl: '/api/artwork/p', backdropUrl: '/api/artwork/b' });
    expect(detail.series!.seasons[0]!.episodes[0]!.stillUrl).toBe('/api/artwork/s');
  });
});

describe('caixa de entrada', () => {
  async function commit(enqueue: () => Promise<unknown>) {
    await mkdir(path.join(dir, '.incoming'));
    await writeFile(path.join(dir, '.incoming', 'u.bin'), 'x');
    const row = {
      id: 'i',
      status: 'NEEDS_REVIEW',
      libraryId: null,
      library: null,
      uploadSessionId: 's',
      uploadSession: { userId: 'u', finalPath: '.incoming/u.bin', checksum: 'abc' },
      storageLocation: null,
      relativePath: 'a.mp4',
      originalFilename: 'a.mp4',
      bytes: 1n,
      probe: {},
      suggestion: null,
      mediaItemId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    vi.mocked(importIntoLibrary).mockResolvedValue({
      mediaItemId: 'm',
      mediaType: 'MOVIE',
      episodeId: null,
      versionId: 'v',
      fileId: 'f',
    });
    const queue = { enqueue: vi.fn(enqueue) };
    const inbox = new InboxService(
      {
        inboxFile: { findFirst: async () => row },
        library: { findFirst: async () => ({ id: 'l', type: 'MOVIE' }) },
        serverSetting: { findUnique: async () => null },
      } as never,
      { guard: {} } as never,
      queue as never,
      { record: vi.fn() } as never,
      { uploadsDir: dir } as never,
      { ensureFolder: vi.fn() } as never,
    );
    const result = await inbox.commit('i', { libraryId: 'l', title: 'x' } as never, admin);
    return { result, queue };
  }

  it('importar manualmente enfileira a miniatura do arquivo', async () => {
    const { queue } = await commit(async () => ({}));
    expect(queue.enqueue).toHaveBeenCalledWith({
      type: 'THUMBNAIL',
      targetId: 'f',
      payload: { fileId: 'f', force: false },
    });
  });

  it('falha de fila não falha a importação', async () => {
    const { result } = await commit(async () => {
      throw new Error('redis fora');
    });
    expect(result).toMatchObject({ mediaItemId: 'm', mediaType: 'MOVIE' });
  });
});
