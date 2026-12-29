/** Regressões dos bloqueios achados pelo QA antes da publicação da 0.2.6. */
import 'reflect-metadata';
import { enqueueMetadataJob } from '@nexora/catalog';
import { Prisma } from '@nexora/database';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JobsService } from '../src/admin/jobs';
import { ArtworkService } from '../src/media/artwork.service';
import { CredentialStore } from '../src/tmdb/credentials';
import { TmdbProcessor } from '../src/tmdb/processor';

const ITEM = '11111111-1111-4111-8111-111111111111';
const JOB = '22222222-2222-4222-8222-222222222222';
const user = { id: 'u', role: { id: 'r', name: 'Administrator' }, permissions: ['library.view'] } as never;
const AT = new Date('2026-01-10T10:00:00Z');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'nexora-regress-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('repetir um pedido manual de informações', () => {
  type Row = { externalId: string; payload: Record<string, unknown>; fetchedAt: Date };

  function setup({
    jobPayload = { itemId: ITEM, requested: 'movie:550', requestedAt: AT.toISOString() } as object,
    status = 'FAILED',
    targetId = ITEM,
    row = {
      externalId: 'movie:771',
      payload: { status: 'MATCHED', error: 'O TMDB está indisponível.' },
      fetchedAt: new Date('2026-01-01T00:00:00Z'),
    } as Row,
    newer = 0,
    ready = true,
    queueFails = false,
  } = {}) {
    const job = {
      id: JOB,
      type: 'METADATA',
      status,
      targetId,
      payload: jobPayload,
      error: 'O TMDB está indisponível.',
      createdAt: AT,
      startedAt: null,
      finishedAt: null,
    };
    const state = { row };
    const prisma = {
      $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
      $executeRaw: async () => 0,
      processingJob: { findUnique: async () => job, findMany: async () => Array.from({ length: newer }, () => ({ payload: {} })) },
      mediaItem: { count: async () => 1 },
      externalMetadata: {
        findMany: async () => [structuredClone(state.row)],
        findUnique: async () => structuredClone(state.row),
        upsert: async ({ update }: { update: Partial<Row> }) => void Object.assign(state.row, update),
        update: async ({ data }: { data: Partial<Row> }) => void Object.assign(state.row, data),
      },
    };
    const queue = {
      enqueue: vi.fn(async (_request: { type: string; targetId: string; payload: object }) => {
        if (queueFails) throw new Error('redis fora');
        return { job: { ...job, id: 'novo', status: 'QUEUED' }, created: true };
      }),
    };
    const tmdb = {
      client: async () => {
        if (!ready) throw Object.assign(new Error('não pronto'), { code: 'TMDB_NOT_READY' });
        return {};
      },
    };
    const audit = { record: vi.fn() };
    const service = new JobsService(prisma as never, queue as never, audit as never, tmdb as never, {} as never);
    return { service, queue, state, audit };
  }

  it('reaplica o vínculo que foi pedido, não o anterior', async () => {
    const { service, queue, state } = setup();
    await service.retry(JOB, user);
    expect(state.row.payload).toMatchObject({ status: 'PENDING', requested: 'movie:550', previousStatus: 'MATCHED', error: null });
    expect(queue.enqueue).toHaveBeenCalledWith({
      type: 'METADATA',
      targetId: ITEM,
      payload: { itemId: ITEM, requested: 'movie:550', requestedAt: expect.any(String) },
    });
  });

  it('atualização sem vínculo continua sendo um pedido explícito', async () => {
    const { service, state } = setup({
      jobPayload: { itemId: ITEM, requested: null, requestedAt: AT.toISOString() },
      status: 'CANCELLED',
    });
    await service.retry(JOB, user);
    expect(state.row.payload).toMatchObject({ status: 'PENDING', requested: null });
  });

  it.each([
    ['há um pedido mais novo', { newer: 1 }],
    [
      'há um pedido pendente',
      { row: { externalId: '', payload: { status: 'PENDING', requested: 'movie:9' }, fetchedAt: new Date(0) } },
    ],
    [
      'a obra foi desvinculada depois',
      { row: { externalId: '', payload: { status: 'UNLINKED' }, fetchedAt: new Date('2026-01-11T00:00:00Z') } },
    ],
    [
      'outro resultado foi aplicado depois',
      { row: { externalId: 'movie:9', payload: { status: 'MATCHED' }, fetchedAt: new Date('2026-01-11T00:00:00Z') } },
    ],
  ])('recusa quando %s', async (_label, options) => {
    const { service, queue, state, audit } = setup(options);
    const before = structuredClone(state.row);
    await expect(service.retry(JOB, user)).rejects.toMatchObject({ code: 'JOB_NOT_RETRYABLE' });
    expect(state.row).toEqual(before);
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('exige consentimento e credencial, inclusive no lote', async () => {
    for (const options of [{}, { targetId: 'bulk', jobPayload: { bulk: true } }]) {
      const { service, queue, state } = setup({ ...options, ready: false });
      await expect(service.retry(JOB, user)).rejects.toMatchObject({ code: 'TMDB_NOT_READY' });
      expect(state.row.payload.status).toBe('MATCHED');
      expect(queue.enqueue).not.toHaveBeenCalled();
    }
  });

  it('falha da fila desfaz o pendente', async () => {
    const { service, state } = setup({ queueFails: true });
    await expect(service.retry(JOB, user)).rejects.toThrow('redis fora');
    expect(state.row.payload).toMatchObject({ status: 'MATCHED', requested: null, error: 'O TMDB está indisponível.' });
  });

  it('job automático é só republicado, sem virar pedido do usuário', async () => {
    const { service, queue, state } = setup({ jobPayload: { itemId: ITEM } });
    await service.retry(JOB, user);
    expect(state.row.payload.status).toBe('MATCHED');
    expect(queue.enqueue).toHaveBeenCalledWith({ type: 'METADATA', targetId: ITEM, payload: { itemId: ITEM } });
  });
});

describe('cancelar um job de informações', () => {
  async function cancel(newer: number) {
    const restored = vi.fn();
    const job = { id: JOB, type: 'METADATA', status: 'QUEUED', targetId: ITEM, payload: {}, createdAt: AT, startedAt: null, finishedAt: null };
    const prisma = {
      $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
      $executeRaw: async () => 0,
      processingJob: {
        findUnique: async () => job,
        updateMany: async () => ({ count: 1 }),
        findMany: async () => Array.from({ length: newer }, () => ({ payload: {} })),
      },
      externalMetadata: {
        findUnique: async () => ({ externalId: '', payload: { status: 'PENDING', requested: 'movie:9' } }),
        update: restored,
      },
    };
    const service = new JobsService(
      prisma as never,
      { remove: vi.fn() } as never,
      { record: vi.fn() } as never,
      {} as never,
      {} as never,
    );
    await service.cancel(JOB, user);
    return restored;
  }

  it('um job substituído não apaga o pedido do mais novo', async () => {
    expect(await cancel(1)).not.toHaveBeenCalled();
  });

  it('o pedido atual volta ao estado anterior', async () => {
    expect(await cancel(0)).toHaveBeenCalledTimes(1);
  });
});

describe('pedido guardado no job de informações', () => {
  const request = { requested: 'movie:550', requestedAt: AT.toISOString() };
  const duplicate = () =>
    new Prisma.PrismaClientKnownRequestError('duplicado', { code: 'P2002', clientVersion: 'x' });

  function setup(active: { status: 'QUEUED' | 'RUNNING'; payload: object }) {
    const job = { id: 'ativo', type: 'METADATA', dedupeKey: `METADATA:${ITEM}`, ...active };
    let released = false;
    const created: object[] = [];
    const updated: object[] = [];
    const prisma = {
      processingJob: {
        create: async ({ data }: { data: { payload: object } }) => {
          if (!released) throw duplicate();
          created.push(data.payload);
          return { id: 'novo', type: 'METADATA', ...data };
        },
        findUnique: async () => job,
        updateMany: async ({ data }: { data: { dedupeKey?: null; payload?: object } }) => {
          if (data.payload) updated.push(data.payload);
          else released = true;
          return { count: 1 };
        },
        update: async () => job,
      },
    };
    const queue = { add: vi.fn(async () => ({})) };
    return { prisma: prisma as never, queue: queue as never, created, updated };
  }

  it('job ainda na fila passa a guardar o pedido mais novo', async () => {
    const { prisma, queue, updated } = setup({ status: 'QUEUED', payload: { itemId: ITEM, requested: 'movie:1' } });
    await enqueueMetadataJob(prisma, queue, ITEM, request);
    expect(updated).toEqual([{ itemId: ITEM, ...request }]);
  });

  it('sem pedido novo, o job na fila não é alterado', async () => {
    const { prisma, queue, updated } = setup({ status: 'QUEUED', payload: { itemId: ITEM, ...request } });
    await enqueueMetadataJob(prisma, queue, ITEM);
    expect(updated).toEqual([]);
  });

  it('o sucessor de um job em execução herda o pedido dele', async () => {
    const { prisma, queue, created } = setup({ status: 'RUNNING', payload: { itemId: ITEM, ...request } });
    await enqueueMetadataJob(prisma, queue, ITEM);
    expect(created).toEqual([{ itemId: ITEM, ...request }]);
  });
});

describe('falha de um job já substituído', () => {
  async function fail(newer: number) {
    const update = vi.fn();
    const prisma = {
      $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
      $executeRaw: async () => 0,
      processingJob: {
        updateMany: async () => ({ count: 1 }),
        findUniqueOrThrow: async () => ({ id: JOB, targetId: ITEM, createdAt: AT, payload: { itemId: ITEM } }),
        update: async () => ({}),
        findMany: async () => Array.from({ length: newer }, () => ({ payload: {} })),
      },
      externalMetadata: {
        findUnique: async () => ({ externalId: '', payload: { status: 'PENDING', requested: 'movie:9' } }),
        update,
      },
    };
    const processor = new TmdbProcessor(prisma as never, {} as never, {} as never, {
      connect: async () => null,
    } as never);
    const queued = { data: { processingJobId: JOB }, attemptsMade: 0, opts: {} };
    await expect(
      (processor as unknown as { process(job: object): Promise<void> }).process(queued),
    ).rejects.toThrow();
    return update;
  }

  it('não apaga o pedido do job mais novo', async () => {
    expect(await fail(1)).not.toHaveBeenCalled();
  });

  it('sem job mais novo, volta ao estado anterior', async () => {
    expect(await fail(0)).toHaveBeenCalledTimes(1);
  });
});

describe('chave do cofre', () => {
  const credential = (index: number) => `${String(index).repeat(2)}${'a1b2c3d4e5f6'.repeat(3)}`.slice(0, 32);

  /** Sem trava no banco (transação falsa): só o sistema de arquivos protege a chave. */
  function store(rows: Map<string, unknown>) {
    const prisma = {
      $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
      $executeRaw: async () => 0,
      serverSetting: {
        findUnique: async () => (rows.has('v') ? { value: rows.get('v') } : null),
        upsert: async ({ create }: { create: { value: unknown } }) => void rows.set('v', create.value),
        deleteMany: async () => void rows.clear(),
      },
    };
    return new CredentialStore(prisma as never, path.join(dir, 'config'), null);
  }

  it('primeiras gravações simultâneas usam uma única chave', async () => {
    const writers = Array.from({ length: 12 }, (_, index) => ({ rows: new Map<string, unknown>(), index }));
    await Promise.all(writers.map(({ rows, index }) => store(rows).save(credential(index))));
    for (const { rows, index } of writers) {
      await expect(store(rows).read()).resolves.toMatchObject({ value: credential(index), unreadable: false });
    }
    expect(readdirSync(path.join(dir, 'config'))).toEqual(['tmdb.key']);
  });

  it('chave existente nunca é substituída', async () => {
    await store(new Map()).save(credential(1));
    const file = path.join(dir, 'config', 'tmdb.key');
    const key = readFileSync(file, 'utf8');
    await store(new Map()).save(credential(2));
    expect(readFileSync(file, 'utf8')).toBe(key);
  });

  it('arquivo de chave que não pode ser lido não derruba a leitura', async () => {
    const rows = new Map<string, unknown>();
    await store(rows).save(credential(1));
    const file = path.join(dir, 'config', 'tmdb.key');
    rmSync(file);
    // Um diretório no lugar do arquivo falha na leitura em qualquer sistema, como uma permissão negada.
    mkdirSync(file);
    await expect(store(rows).read()).resolves.toMatchObject({ value: null, unreadable: true });
    await expect(store(rows).save(credential(1))).rejects.toMatchObject({ code: 'TMDB_KEY_UNAVAILABLE' });
  });
});

describe('arte do TMDB ausente do cache', () => {
  const TMDB = `tmdb/${'a'.repeat(32)}.jpg`;
  const LOCAL = 'thumbnails/33333333-3333-4333-8333-333333333333.jpg';
  const BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

  async function send(owner: object, fallbacks: { localPath: string }[]) {
    mkdirSync(path.join(dir, 'thumbnails'), { recursive: true });
    writeFileSync(path.join(dir, LOCAL), BYTES);
    const findMany = vi.fn(async (_args: object) => fallbacks);
    const prisma = {
      artwork: {
        findFirst: async () => ({
          localPath: TMDB,
          type: 'POSTER',
          mediaItemId: null,
          seasonId: null,
          episodeId: null,
          personId: null,
          ...owner,
        }),
        findMany,
      },
    };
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
    const service = new ArtworkService(prisma as never, { cacheDir: dir } as never);
    const sent = service.send(ITEM, user, { method: 'GET' } as never, response as never);
    return { sent, findMany, headers, body: () => Buffer.concat(chunks) };
  }

  it('serve o quadro do vídeo do mesmo dono, sem cache imutável', async () => {
    const result = await send({ mediaItemId: ITEM }, [
      { localPath: 'thumbnails/44444444-4444-4444-8444-444444444444.jpg' },
      { localPath: LOCAL },
    ]);
    await result.sent;
    expect(result.body()).toEqual(BYTES);
    expect(result.headers['Cache-Control']).toBe('private, no-cache');
    expect(result.findMany).toHaveBeenCalledWith({
      where: { mediaItemId: ITEM, type: 'POSTER', localPath: { startsWith: 'thumbnails/' } },
      select: { localPath: true },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('sem quadro local: 404', async () => {
    const result = await send({ episodeId: ITEM }, []);
    await expect(result.sent).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('foto de pessoa não tem reserva', async () => {
    const result = await send({ personId: ITEM }, [{ localPath: LOCAL }]);
    await expect(result.sent).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(result.findMany).not.toHaveBeenCalled();
  });
});
