/** Camada de API do motor de metadados, com banco e fila falsos: identificadores sintéticos. */
import 'reflect-metadata';
import { dedupeKeyOf, enqueueAutoMetadata, enqueueEngineJob } from '@nexora/catalog';
import { Prisma } from '@nexora/database';
import { describe, expect, it, vi } from 'vitest';
import { toErrorResponse } from '../src/core/exception.filter';
import { QueueService } from '../src/core/queue.service';
import { createValidationPipe } from '../src/core/validation';
import { DeleteEngineImageDto, EngineIdentifyDto, UpdateEngineSettingsDto } from '../src/metadata/dto';
import { engineError } from '../src/metadata/errors';
import { MetadataEngineProcessor } from '../src/metadata/processor';
import { markEnginePending, MetadataService, restoreEnginePending } from '../src/metadata/service';
import { ProviderError } from '../src/metadata/types';
import { superseded } from '../src/tmdb/state';

const ITEM = '11111111-1111-4111-8111-111111111111';
const EPISODE = '33333333-3333-4333-8333-333333333333';
const user = { id: 'u', role: { id: 'r', name: 'Administrator' }, permissions: [] } as never;

type Data = Record<string, unknown>;

/** `ProcessingJob` em memória, com a chave de deduplicação única. */
function jobStore() {
  const rows: Data[] = [];
  const matches = (row: Data, where: Data) => Object.entries(where).every(([key, value]) => row[key] === value);
  const processingJob = {
    create: async ({ data }: { data: Data }) => {
      if (rows.some((row) => row.dedupeKey === data.dedupeKey)) {
        throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });
      }
      const row = { id: `j${rows.length + 1}`, status: 'QUEUED', createdAt: new Date(), ...data };
      rows.push(row);
      return { ...row };
    },
    findUnique: async ({ where }: { where: Data }) => {
      const row = rows.find((entry) => matches(entry, where));
      return row ? { ...row } : null;
    },
    updateMany: async ({ where, data }: { where: Data; data: Data }) => {
      const found = rows.filter((entry) => matches(entry, where));
      found.forEach((row) => Object.assign(row, data));
      return { count: found.length };
    },
  };
  const add = vi.fn(async (..._args: unknown[]) => undefined);
  return { rows, prisma: { processingJob }, queue: { add } as never, add };
}

describe('fila do motor', () => {
  it('a chave separa o motor dos fornecedores antigos', () => {
    const key = (targetId: string, payload: object) => dedupeKeyOf({ type: 'METADATA', targetId, payload });
    expect(key(ITEM, { engine: 'v2', provider: 'kitsu' })).toBe(`METADATA:engine:${ITEM}`);
    expect(key('bulk', { engine: 'v2' })).toBe('METADATA:engine:bulk');
    expect(key(ITEM, { provider: 'tvmaze' })).toBe(`METADATA:tvmaze:${ITEM}`);
    expect(key(ITEM, {})).toBe(`METADATA:${ITEM}`);
  });

  const request = (mode: string, extra: object = {}) => ({ targetId: ITEM, payload: { mode, itemId: ITEM, ...extra } });

  it('job na fila passa a levar o pedido manual, e o automático não o engole de volta', async () => {
    const { prisma, queue, rows, add } = jobStore();
    await enqueueEngineJob(prisma as never, queue, request('auto'));
    const manual = await enqueueEngineJob(prisma as never, queue, request('identify', { externalId: '7' }));
    expect(manual.created).toBe(false);
    await enqueueEngineJob(prisma as never, queue, request('auto'));
    await enqueueEngineJob(prisma as never, queue, request('refresh', { automatic: true }));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toMatchObject({ engine: 'v2', mode: 'identify', externalId: '7' });
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('job em execução ganha um sucessor; o lote não', async () => {
    const { prisma, queue, rows } = jobStore();
    await enqueueEngineJob(prisma as never, queue, request('identify'));
    rows[0]!.status = 'RUNNING';
    const next = await enqueueEngineJob(prisma as never, queue, request('refresh'));
    expect(next.created).toBe(true);
    expect(rows.map((row) => row.dedupeKey)).toEqual([null, `METADATA:engine:${ITEM}`]);

    const bulk = { targetId: 'bulk', payload: { mode: 'bulk' } };
    await enqueueEngineJob(prisma as never, queue, bulk);
    rows.at(-1)!.status = 'RUNNING';
    expect((await enqueueEngineJob(prisma as never, queue, bulk)).created).toBe(false);
  });

  it('QueueService manda o pedido do motor para a fila dele', async () => {
    const engine = jobStore();
    const service = new QueueService(engine.prisma as never, {} as never);
    Object.defineProperty(service, 'metadataEngine', { value: engine.queue });
    await service.enqueue({ type: 'METADATA', targetId: ITEM, payload: { engine: 'v2', mode: 'auto' } });
    expect(engine.add).toHaveBeenCalledOnce();
    expect(engine.rows[0]!.dedupeKey).toBe(`METADATA:engine:${ITEM}`);
  });

  it('mídia nova entra no motor só com consentimento e automático ligados', async () => {
    const run = async (value: object) => {
      const store = jobStore();
      const prisma = {
        ...store.prisma,
        serverSetting: {
          findUnique: async ({ where }: { where: { key: string } }) =>
            where.key === 'metadata.engine' ? { value } : null,
        },
      };
      const queued = await enqueueAutoMetadata(prisma as never, {} as never, ITEM, store.queue);
      return { queued, rows: store.rows };
    };
    expect(await run({ autoIdentify: true })).toMatchObject({ queued: false, rows: [] });
    const on = await run({ consent: true, autoIdentify: true });
    expect(on.queued).toBe(true);
    expect(on.rows[0]!.payload).toEqual({ engine: 'v2', mode: 'auto', itemId: ITEM });
  });
});

/** Linhas de `ExternalMetadata` de uma única obra. */
function metadataRows(initial: { provider: string; payload: Data }[] = []) {
  const rows = initial.map((row) => ({ externalId: '', fetchedAt: new Date(0), ...row }));
  const byKey = (where: { mediaItemId_provider: { provider: string } }) =>
    rows.find((row) => row.provider === where.mediaItemId_provider.provider);
  const prisma = {
    $transaction: async (run: (tx: unknown) => unknown): Promise<unknown> => run(prisma),
    $executeRaw: async () => 0,
    mediaItem: { findUnique: async () => ({ type: 'SERIES', library: { type: 'ANIME' } }) },
    externalMetadata: {
      findMany: async () => structuredClone(rows),
      upsert: async ({ where, create, update }: { where: never; create: never; update: object }) => {
        const row = byKey(where);
        if (row) Object.assign(row, update);
        else rows.push({ ...(create as (typeof rows)[number]), fetchedAt: new Date() });
      },
      update: async ({ where, data }: { where: never; data: object }) => void Object.assign(byKey(where)!, data),
    },
  };
  return { rows, prisma };
}

describe('estado pendente', () => {
  const linked = {
    provider: 'anilist',
    payload: { v: 2, role: 'primary', status: 'MATCHED', entries: [{ externalId: '1', primary: true }] },
  };

  it('pedido para outro provedor marca a linha primária e volta ao vínculo anterior', async () => {
    const { rows, prisma } = metadataRows([linked]);
    await markEnginePending(prisma as never, ITEM, { provider: 'kitsu', requested: 'kitsu:2' });
    await markEnginePending(prisma as never, ITEM, { provider: 'kitsu', requested: 'kitsu:3' });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toMatchObject({
      status: 'PENDING',
      previousStatus: 'MATCHED',
      requested: 'kitsu:3',
      entries: linked.payload.entries,
    });
    await restoreEnginePending(prisma as never, ITEM, 'falhou');
    expect(rows[0]!.payload).toMatchObject({ status: 'MATCHED', previousStatus: null, requested: null, error: 'falhou' });
  });

  it('sem vínculo cria a linha mínima, que volta a NONE', async () => {
    const { rows, prisma } = metadataRows();
    await markEnginePending(prisma as never, ITEM, { provider: 'anilist', requested: 'anilist:1' });
    expect(rows[0]!.payload).toMatchObject({ v: 2, role: 'primary', status: 'PENDING', engineKind: 'anime' });
    await restoreEnginePending(prisma as never, ITEM, 'falhou');
    expect(rows[0]!.payload).toMatchObject({ status: 'NONE', error: 'falhou' });
  });

  it('não mexe no que não está pendente', async () => {
    const { rows, prisma } = metadataRows([linked]);
    await restoreEnginePending(prisma as never, ITEM, 'falhou');
    expect(rows[0]!.payload).toBe(linked.payload);
  });
});

describe('processador', () => {
  async function run(payload: object, result: object | Error, attemptsMade = 0) {
    const { rows, prisma } = metadataRows([
      { provider: 'anilist', payload: { role: 'primary', status: 'PENDING', previousStatus: 'MATCHED' } },
    ]);
    const updates: Data[] = [];
    const job = { id: 'j', targetId: ITEM, createdAt: new Date(), payload: { engine: 'v2', itemId: ITEM, ...payload } };
    const db = {
      ...prisma,
      processingJob: {
        updateMany: async () => ({ count: 1 }),
        findUniqueOrThrow: async () => job,
        findMany: async () => [],
        update: async ({ data }: { data: Data }) => void updates.push(data),
      },
    };
    const answer = vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    });
    const engine = { identify: answer, refresh: answer, getState: async () => ({ status: 'PENDING' }) };
    const processor = new MetadataEngineProcessor(db as never, {} as never, {} as never, { engine } as never);
    const error = await processor
      .process({ data: { processingJobId: 'j' }, attemptsMade, opts: { attempts: 3 } } as never)
      .catch((caught: unknown) => caught);
    return { updates, error, status: rows[0]!.payload.status, error_: rows[0]!.payload.error, answer };
  }

  it('pedido manual sem resultado devolve o estado anterior', async () => {
    const done = await run({ mode: 'identify' }, { outcome: 'notFound' });
    expect(done).toMatchObject({ status: 'MATCHED', error_: 'Nenhuma correspondência encontrada.' });
    expect(done.updates.at(-1)).toMatchObject({ status: 'COMPLETED', result: { outcome: 'notFound' } });
  });

  it('falha do provedor tenta de novo e só restaura na última', async () => {
    const failure = new ProviderError('unavailable', 'anilist');
    const first = await run({ mode: 'refresh' }, failure);
    expect(first).toMatchObject({ status: 'PENDING' });
    expect(first.updates.at(-1)).toMatchObject({ status: 'QUEUED' });
    const last = await run({ mode: 'refresh' }, failure, 2);
    expect(last).toMatchObject({ status: 'MATCHED', error_: failure.message });
    expect(last.updates.at(-1)).toMatchObject({ status: 'FAILED', dedupeKey: null });
  });

  it('erro do motor é definitivo e o automático não passa na frente do pedido pendente', async () => {
    const denied = await run({ mode: 'identify' }, engineError('METADATA_CONSENT_REQUIRED'));
    expect(denied.updates.at(-1)).toMatchObject({ status: 'FAILED' });
    expect((denied.error as Error).name).toBe('UnrecoverableError');
    const auto = await run({ mode: 'auto' }, { outcome: 'matched' });
    expect(auto.answer).not.toHaveBeenCalled();
    expect(auto.status).toBe('PENDING');
  });
});

describe('atualização automática e convivência com o TMDB', () => {
  it('quem acabou de ser tentado espera um dia e não segura os demais', async () => {
    const recent = new Date().toISOString();
    const stale = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const rows = Array.from({ length: 130 }, (_, index) => ({
      mediaItemId: `item-${index}`,
      provider: 'anilist',
      payload: {
        role: 'primary',
        status: 'MATCHED',
        // Os 105 mais antigos falharam há pouco.
        ...(index < 105 ? { autoRefreshAt: recent } : index === 105 ? { autoRefreshAt: stale } : {}),
      } as Data,
    }));
    const find = (where: { mediaItemId_provider: { mediaItemId: string } }) =>
      rows.find((row) => row.mediaItemId === where.mediaItemId_provider.mediaItemId)!;
    const db: Data = {
      $transaction: async (run: (tx: unknown) => unknown): Promise<unknown> => run(db),
      $executeRaw: async () => 0,
      externalMetadata: {
        findMany: async ({ skip, take }: { skip: number; take: number }) => structuredClone(rows.slice(skip, skip + take)),
        findUnique: async ({ where }: { where: never }) => structuredClone(find(where)),
        update: async ({ where, data }: { where: never; data: object }) => void Object.assign(find(where), data),
      },
    };
    const enqueue = vi.fn(async (_request: { targetId: string }) => undefined);
    const processor = new MetadataEngineProcessor(db as never, {} as never, { enqueue } as never, {} as never);
    const update = () => (processor as unknown as { autoUpdate(): Promise<void> }).autoUpdate();

    await update();
    expect(enqueue.mock.calls.map(([request]) => request.targetId)).toEqual(
      Array.from({ length: 10 }, (_, index) => `item-${105 + index}`),
    );
    expect(Date.parse(rows[105]!.payload.autoRefreshAt as string)).toBeGreaterThan(Date.parse(stale));
    enqueue.mockClear();
    await update();
    expect(enqueue.mock.calls[0]![0].targetId).toBe('item-115');
  });

  it('job do motor não substitui o pedido do TMDB', async () => {
    const newer = [{ payload: { engine: 'v2', mode: 'auto' } }];
    const db = { processingJob: { findMany: async () => newer } };
    const job = { id: 'j', targetId: ITEM, createdAt: new Date(0), payload: { itemId: ITEM } };
    await expect(superseded(db as never, job)).resolves.toBe(false);
    newer.push({ payload: { itemId: ITEM } as never });
    await expect(superseded(db as never, job)).resolves.toBe(true);
  });
});

describe('rotas do motor', () => {
  it('erros do motor e do provedor saem no envelope padrão', () => {
    expect(toErrorResponse(engineError('METADATA_NOT_LINKED'))).toMatchObject({
      status: 409,
      body: { error: { code: 'METADATA_NOT_LINKED' } },
    });
    expect(toErrorResponse(new ProviderError('rate_limited', 'jikan'))).toMatchObject({
      status: 503,
      body: { error: { code: 'METADATA_UNAVAILABLE' } },
    });
  });

  it('valida os corpos', async () => {
    const pipe = createValidationPipe();
    const check = (metatype: new () => object, value: object) => pipe.transform(value, { type: 'body', metatype });
    await expect(
      check(UpdateEngineSettingsDto, { concurrency: 'auto', priority: { anime: ['kitsu'] }, providers: { jikan: { enabled: false } } }),
    ).resolves.toMatchObject({ concurrency: 'auto', providers: { jikan: { enabled: false } } });
    for (const bad of [{ concurrency: 5 }, { priority: { anime: ['x'] } }, { language: 'português' }, { consent: 'sim' }]) {
      await expect(check(UpdateEngineSettingsDto, bad)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    await expect(check(EngineIdentifyDto, { provider: 'kitsu', externalId: '../1' })).rejects.toBeDefined();
    await expect(check(DeleteEngineImageDto, { kind: 'logo' })).rejects.toBeDefined();
  });

  function service(deleted = 2) {
    const deleteMany = vi.fn(async (_args: { where: Data }) => ({ count: deleted }));
    const prisma = {
      mediaItem: { findFirst: async () => ({ id: ITEM, type: 'SERIES' }) },
      episode: { count: async ({ where }: { where: { id: string } }) => (where.id === EPISODE ? 1 : 0) },
      artwork: { deleteMany },
    };
    const audit = { record: vi.fn(async () => undefined) };
    const created = new MetadataService(prisma as never, { cacheDir: 'cache' } as never, {} as never, audit as never);
    return { service: created, deleteMany, audit };
  }

  it('remove só imagens baixadas pelo motor, do dono pedido', async () => {
    const { service: metadata, deleteMany, audit } = service();
    const folders = ['anilist', 'kitsu', 'jikan', 'wikidata'].map((f) => ({ localPath: { startsWith: `${f}/` } }));
    expect(await metadata.removeImage(ITEM, { kind: 'backdrop' }, user)).toEqual({ removed: 2 });
    expect(deleteMany).toHaveBeenLastCalledWith({ where: { mediaItemId: ITEM, type: 'BACKDROP', OR: folders } });
    await metadata.removeImage(ITEM, { kind: 'still', episodeId: EPISODE }, user);
    expect(deleteMany).toHaveBeenLastCalledWith({ where: { episodeId: EPISODE, type: 'THUMBNAIL', OR: folders } });
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'metadata.image_removed',
        details: { kind: 'still', episodeId: EPISODE, removed: 2 },
      }),
    );
  });

  it('still exige um episódio desta obra', async () => {
    const { service: metadata, deleteMany } = service();
    await expect(metadata.removeImage(ITEM, { kind: 'still' }, user)).rejects.toMatchObject({
      code: 'METADATA_INVALID_INPUT',
    });
    await expect(metadata.removeImage(ITEM, { kind: 'still', episodeId: ITEM }, user)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('prévia só aceita arquivo com o formato gravado pelo motor', async () => {
    const { service: metadata } = service();
    for (const [provider, file] of [['tmdb', `${'a'.repeat(32)}.jpg`], ['kitsu', '../segredo'], ['kitsu', `${'a'.repeat(32)}.jpg`]]) {
      await expect(metadata.previewFile(provider!, file!)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
  });
});
