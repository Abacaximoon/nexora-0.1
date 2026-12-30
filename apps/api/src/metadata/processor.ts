/**
 * Fila do motor de metadados. Roda na API, que é quem tem acesso à internet; o worker só enfileira.
 * A concorrência é lida na inicialização: mudar a configuração vale a partir do próximo reinício.
 * A ordem dos pedidos de uma mesma obra é garantida em memória (a API roda em instância única).
 */
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  isManualEngineRequest,
  MAX_ATTEMPTS,
  METADATA_ENGINE_QUEUE_NAME,
  METADATA_IMAGES,
  publishJob,
  redisConnection,
  type QueueData,
} from '@nexora/catalog';
import type { Prisma, ProcessingJob } from '@nexora/database';
import { ENGINE_PROVIDERS } from '@nexora/shared';
import { UnrecoverableError, Worker, type Job } from 'bullmq';
import type Redis from 'ioredis';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { ENV, type AppEnv } from '../core/env';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import { lockTmdb } from '../tmdb/state';
import { purgeMetadataCache } from './cache-store';
import type { IdentifyResult } from './engine';
import { EngineError, engineError } from './errors';
import { removeStalePreviews } from './images';
import { enginePayload, type EnginePayload } from './plan';
import { engineSuperseded, MetadataService, restoreEnginePending, type EngineJobPayload } from './service';
import { readEngineSettings, readEngineState } from './settings';
import { ProviderError } from './types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const REFRESH_AFTER = 30 * DAY;
const REFRESH_BATCH = 10;
const REFRESH_PAGE = 100;
const IMAGE_BATCH = 50;
const GIVE_UP_AFTER = 5;

const PROVIDER_IDS: string[] = [...ENGINE_PROVIDERS];

const NO_MATCH = 'Nenhuma correspondência encontrada.';
const NO_ANSWER = 'O provedor não respondeu.';
const UNEXPECTED = 'Falha inesperada ao buscar informações.';

const triedRecently = (payload: Prisma.JsonValue) => {
  const at = (payload as { autoRefreshAt?: unknown } | null)?.autoRefreshAt;
  return typeof at === 'string' && Date.now() - Date.parse(at) < DAY;
};

const primaryOf = (rows: { payload: Prisma.JsonValue }[]) =>
  rows
    .map((row) => enginePayload((row.payload ?? {}) as unknown as Partial<EnginePayload>))
    .find((payload) => payload.role === 'primary');

@Injectable()
export class MetadataEngineProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetadataEngineProcessor.name);
  private connection?: Redis;
  private worker?: Worker<QueueData>;
  private timers: NodeJS.Timeout[] = [];
  private maintaining = false;
  private readonly busy = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly queue: QueueService,
    private readonly metadata: MetadataService,
  ) {}

  async onModuleInit(): Promise<void> {
    const settings = await readEngineSettings(this.prisma).catch(() => null);
    this.connection = redisConnection(this.env.redisUrl);
    this.worker = new Worker<QueueData>(METADATA_ENGINE_QUEUE_NAME, (job) => this.process(job), {
      connection: this.connection,
      concurrency: typeof settings?.concurrency === 'number' ? settings.concurrency : 2,
    });
    this.worker.on('error', (error) => this.logger.warn(`Erro na fila do motor: ${error.message}`));
    const run = () =>
      void this.maintain().catch((error: unknown) =>
        this.logger.warn(`Manutenção do motor falhou: ${(error as Error).message}`),
      );
    this.timers = [setTimeout(run, 15_000), setInterval(run, HOUR)];
    for (const timer of this.timers) timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.timers.forEach(clearTimeout);
    await Promise.race([
      this.worker?.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 5000).unref()),
    ]);
    this.connection?.disconnect();
  }

  async process(queued: Job<QueueData>): Promise<void> {
    const id = queued.data.processingJobId;
    if (!id) return;
    const attempt = queued.attemptsMade + 1;
    const claimed = await this.prisma.processingJob.updateMany({
      where: { id, status: { in: ['QUEUED', 'RUNNING'] } },
      data: { status: 'RUNNING', attempts: attempt, startedAt: new Date(), error: null },
    });
    if (!claimed.count) return;
    const job = await this.prisma.processingJob.findUniqueOrThrow({ where: { id } });
    const payload = (job.payload ?? {}) as unknown as EngineJobPayload;
    const bulk = payload.bulk === true || payload.mode === 'bulk';

    try {
      const result = bulk
        ? await this.bulk(job, payload)
        : await this.serialized(payload.itemId ?? id, () => this.single(job, payload));
      await this.prisma.processingJob.update({
        where: { id },
        data: { status: 'COMPLETED', progress: 100, result, dedupeKey: null, finishedAt: new Date() },
      });
    } catch (error) {
      const permanent = error instanceof EngineError;
      const final = permanent || attempt >= (queued.opts.attempts ?? MAX_ATTEMPTS);
      const message = permanent || error instanceof ProviderError ? (error as Error).message : UNEXPECTED;
      this.logger.warn(`Job do motor ${id} falhou (${attempt}): ${(error as Error).message}`);
      await this.prisma.processingJob.update({
        where: { id },
        data: final
          ? { status: 'FAILED', error: message, dedupeKey: null, finishedAt: new Date() }
          : { status: 'QUEUED', error: message },
      });
      if (final && !bulk) await this.release(job, payload, message);
      throw permanent ? new UnrecoverableError(message) : error;
    }
  }

  /** Dois pedidos da mesma obra nunca rodam ao mesmo tempo: o mais novo é aplicado por último. */
  private async serialized<T>(key: string, run: () => Promise<T>): Promise<T> {
    const next = (this.busy.get(key) ?? Promise.resolve()).then(run, run);
    this.busy.set(key, next);
    try {
      return await next;
    } finally {
      if (this.busy.get(key) === next) this.busy.delete(key);
    }
  }

  private async release(job: ProcessingJob, payload: EngineJobPayload, message: string): Promise<void> {
    if (!payload.itemId || !isManualEngineRequest(payload)) return;
    if (await engineSuperseded(this.prisma, job)) return;
    await restoreEnginePending(this.prisma, payload.itemId, message);
  }

  private async single(job: ProcessingJob, payload: EngineJobPayload): Promise<Prisma.InputJsonValue> {
    const { itemId, mode, provider, externalId, year, grouping } = payload;
    if (!itemId) throw engineError('METADATA_INVALID_INPUT', 'Dados do job inválidos.');
    const { engine } = this.metadata;
    const manual = isManualEngineRequest(payload);

    let result: IdentifyResult;
    // A obra espera um pedido do usuário: o sistema não passa na frente.
    if (!manual && (await engine.getState(itemId))?.status === 'PENDING') result = { outcome: 'skipped' };
    else if (mode === 'auto') result = await engine.identify(itemId, { auto: true });
    else if (mode === 'identify') result = await engine.identify(itemId, { provider, externalId, year, grouping });
    else if (mode === 'refresh') result = await engine.refresh(itemId);
    else if (mode === 'grouping' && grouping) result = await engine.setGrouping(itemId, grouping);
    else throw engineError('METADATA_INVALID_INPUT', 'Dados do job inválidos.');

    if (result.outcome !== 'matched') {
      await this.release(job, payload, result.outcome === 'skipped' ? NO_ANSWER : NO_MATCH);
    }
    return { outcome: result.outcome, provider: result.provider ?? null };
  }

  private async bulk(job: ProcessingJob, { libraryId, refresh }: EngineJobPayload): Promise<Prisma.InputJsonValue> {
    const items = await this.prisma.mediaItem.findMany({
      where: libraryId ? { libraryId } : {},
      select: {
        id: true,
        externalMetadata: { where: { provider: { in: PROVIDER_IDS } }, select: { payload: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const targets = items.filter((item) => {
      const status = primaryOf(item.externalMetadata)?.status ?? 'NONE';
      return refresh ? status === 'MATCHED' : !['MATCHED', 'UNLINKED', 'PENDING'].includes(status);
    });

    const { engine } = this.metadata;
    const counters = { matched: 0, ambiguous: 0, notFound: 0, skipped: 0, failed: 0 };
    let consecutive = 0;
    let reported = 0;
    for (const [index, item] of targets.entries()) {
      // Lido a cada obra: consentimento retirado vale na hora.
      if (!(await readEngineSettings(this.prisma)).consent) throw engineError('METADATA_CONSENT_REQUIRED');
      const since = new Date().toISOString();
      let outage: ProviderError | null = null;
      try {
        const { outcome } = await this.serialized(item.id, () =>
          refresh ? engine.refresh(item.id) : engine.identify(item.id, { auto: true }),
        );
        // O motor absorve a falha do provedor e devolve "skipped": o registro de erros diz se foi isso.
        const [latest] = outcome === 'skipped' ? (await readEngineState(this.prisma)).errors : [];
        if (latest && latest.at >= since) {
          outage = new ProviderError('unavailable', latest.provider as ProviderError['provider']);
          counters.failed += 1;
        } else {
          counters[outcome] += 1;
        }
      } catch (error) {
        if (error instanceof ProviderError) outage = error;
        else if (!(error instanceof EngineError) || error.code === 'METADATA_CONSENT_REQUIRED') throw error;
        counters.failed += 1;
        this.logger.warn(`Informações não obtidas (${item.id}): ${(error as Error).message}`);
      }
      consecutive = outage ? consecutive + 1 : 0;
      if (outage && consecutive >= GIVE_UP_AFTER) throw outage;
      const percent = Math.floor(((index + 1) / targets.length) * 99);
      if (percent !== reported) {
        reported = percent;
        await this.prisma.processingJob.update({ where: { id: job.id }, data: { progress: percent } });
      }
    }
    return { total: targets.length, ...counters };
  }

  // ------------------------------------------------------------ manutenção

  /** Retoma pedidos perdidos, limpa o cache, repõe imagens apagadas e atualiza o que envelheceu. */
  async maintain(): Promise<void> {
    if (this.maintaining) return;
    this.maintaining = true;
    try {
      await this.republish();
      await this.releasePending();
      await purgeMetadataCache(this.prisma);
      await removeStalePreviews(this.env.cacheDir);
      const settings = await readEngineSettings(this.prisma);
      if (!settings.consent) return;
      await this.restoreImages();
      if (settings.autoUpdate) await this.autoUpdate();
    } finally {
      this.maintaining = false;
    }
  }

  private async republish(): Promise<void> {
    const active = await this.prisma.processingJob.findMany({
      where: {
        type: 'METADATA',
        status: { in: ['QUEUED', 'RUNNING'] },
        createdAt: { lt: new Date(Date.now() - 30_000) },
        payload: { path: ['engine'], equals: 'v2' },
      },
      take: 500,
    });
    for (const job of active) {
      const queued = await this.queue.metadataEngine.getJob(job.id);
      if (!queued) await publishJob(this.queue.metadataEngine, job);
      else if (await queued.isFailed()) {
        await this.prisma.processingJob.update({
          where: { id: job.id },
          data: {
            status: 'FAILED',
            dedupeKey: null,
            error: 'O processamento foi interrompido.',
            finishedAt: new Date(),
          },
        });
      }
    }
  }

  /** Pedido pendente sem job (cancelado ou perdido) volta ao estado anterior. */
  private async releasePending(): Promise<void> {
    const rows = await this.prisma.externalMetadata.findMany({
      where: { provider: { in: PROVIDER_IDS }, payload: { path: ['status'], equals: 'PENDING' } },
      select: { mediaItemId: true, payload: true },
    });
    for (const row of rows) {
      // Recém-criado: o job pode ainda estar sendo gravado.
      const since = (row.payload as { pendingAt?: string | null } | null)?.pendingAt;
      if (since && Date.now() - Date.parse(since) < 60_000) continue;
      const active = await this.prisma.processingJob.count({
        where: {
          type: 'METADATA',
          targetId: row.mediaItemId,
          status: { in: ['QUEUED', 'RUNNING'] },
          payload: { path: ['engine'], equals: 'v2' },
        },
      });
      if (!active) await restoreEnginePending(this.prisma, row.mediaItemId, 'O pedido não foi processado.');
    }
  }

  private async enqueue(itemId: string, mode: 'auto' | 'refresh'): Promise<void> {
    await this.queue.enqueue({
      type: 'METADATA',
      targetId: itemId,
      payload: { engine: 'v2', mode, automatic: true, itemId },
    });
  }

  private async restoreImages(): Promise<void> {
    const rows = await this.prisma.artwork.findMany({
      where: { OR: METADATA_IMAGES.map((folder) => ({ localPath: { startsWith: `${folder}/` } })) },
      select: {
        localPath: true,
        mediaItemId: true,
        season: { select: { seriesId: true } },
        episode: { select: { season: { select: { seriesId: true } } } },
        person: { select: { credits: { select: { mediaItemId: true }, take: 1 } } },
      },
    });
    const owners = new Set<string>();
    for (const row of rows) {
      if (await stat(path.join(this.env.cacheDir, row.localPath!)).catch(() => null)) continue;
      const owner =
        row.mediaItemId ??
        row.season?.seriesId ??
        row.episode?.season.seriesId ??
        row.person?.credits[0]?.mediaItemId;
      if (owner) owners.add(owner);
      if (owners.size >= IMAGE_BATCH) break;
    }
    for (const itemId of owners) {
      const links = await this.prisma.externalMetadata.findMany({
        where: { mediaItemId: itemId, provider: { in: PROVIDER_IDS } },
        select: { payload: true },
      });
      await this.enqueue(itemId, primaryOf(links)?.status === 'MATCHED' ? 'refresh' : 'auto');
    }
  }

  /**
   * Os vínculos mais antigos primeiro. Cada tentativa é carimbada na linha, então quem falha sempre
   * espera um dia e não segura os demais.
   */
  private async autoUpdate(): Promise<void> {
    const due: { mediaItemId: string; provider: string }[] = [];
    for (let skip = 0; due.length < REFRESH_BATCH; skip += REFRESH_PAGE) {
      const rows = await this.prisma.externalMetadata.findMany({
        where: {
          provider: { in: PROVIDER_IDS },
          fetchedAt: { lt: new Date(Date.now() - REFRESH_AFTER) },
          AND: [
            { payload: { path: ['role'], equals: 'primary' } },
            { payload: { path: ['status'], equals: 'MATCHED' } },
          ],
        },
        select: { mediaItemId: true, provider: true, payload: true },
        orderBy: [{ fetchedAt: 'asc' }, { mediaItemId: 'asc' }],
        skip,
        take: REFRESH_PAGE,
      });
      for (const row of rows) {
        if (due.length < REFRESH_BATCH && !triedRecently(row.payload)) due.push(row);
      }
      if (rows.length < REFRESH_PAGE) break;
    }
    for (const { mediaItemId, provider } of due) {
      if (await this.stampRefresh(mediaItemId, provider)) await this.enqueue(mediaItemId, 'refresh');
    }
  }

  private stampRefresh(mediaItemId: string, provider: string): Promise<boolean> {
    const where = { mediaItemId_provider: { mediaItemId, provider } };
    return this.prisma.$transaction(async (tx) => {
      await lockTmdb(tx, mediaItemId);
      const row = await tx.externalMetadata.findUnique({ where, select: { payload: true } });
      const payload = (row?.payload ?? {}) as Prisma.JsonObject;
      if (payload.status !== 'MATCHED' || triedRecently(payload)) return false;
      await tx.externalMetadata.update({
        where,
        data: { payload: { ...payload, autoRefreshAt: new Date().toISOString() } },
      });
      return true;
    });
  }
}
