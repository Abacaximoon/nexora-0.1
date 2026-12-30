/**
 * Fila de informações externas. Roda na API: o worker fica em uma rede sem saída para a internet e
 * só enfileira.
 */
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  MAX_ATTEMPTS,
  metadataRequest,
  METADATA_QUEUE_NAME,
  providerOf,
  PROVIDERS,
  publishJob,
  readTmdbPreferences,
  redisConnection,
  TMDB,
  TMDB_IMAGES,
  TVMAZE,
  TVMAZE_IMAGES,
  type QueueData,
} from '@nexora/catalog';
import type { Prisma, ProcessingJob } from '@nexora/database';
import type { MetadataProvider, TmdbBulkJobResult, TmdbItemJobResult } from '@nexora/shared';
import { UnrecoverableError, Worker, type Job } from 'bullmq';
import type Redis from 'ioredis';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { ENV, type AppEnv } from '../core/env';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import { PREVIEWS as TVMAZE_PREVIEWS, tvmazeSource } from '../tvmaze/source';
import { TvmazeService } from '../tvmaze/tvmaze.service';
import { TmdbError } from './client';
import { detach, eligible, Enricher } from './enrich';
import { removeStalePreviews } from './images';
import { isSourceError, tmdbSource } from './source';
import { heldElsewhere, holds, isEngineJob, linkOf, readPayload, restorePending, superseded } from './state';
import { TmdbService } from './tmdb.service';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Os termos do TMDB proíbem guardar os dados por mais de 6 meses: renova antes e, sem isso, apaga. */
const REFRESH_AFTER = 150 * DAY;
const EXPIRE_AFTER = 180 * DAY;
const BATCH = 100;
const GIVE_UP_AFTER = 5;

class Permanent extends Error {}

const notReady = (provider: MetadataProvider) =>
  new Permanent(
    provider === TVMAZE
      ? 'O envio ao TVmaze não está autorizado.'
      : 'O TMDB não está configurado ou o envio não está autorizado.',
  );

@Injectable()
export class TmdbProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TmdbProcessor.name);
  private connection?: Redis;
  private worker?: Worker<QueueData>;
  private timers: NodeJS.Timeout[] = [];
  private maintaining = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly queue: QueueService,
    private readonly tmdb: TmdbService,
    private readonly tvmaze?: TvmazeService,
  ) {}

  private service(provider: MetadataProvider) {
    return provider === TVMAZE ? this.tvmaze! : this.tmdb;
  }

  onModuleInit(): void {
    this.connection = redisConnection(this.env.redisUrl);
    this.worker = new Worker<QueueData>(METADATA_QUEUE_NAME, (job) => this.process(job), {
      connection: this.connection,
      // Um lote longo não pode segurar a correção manual de uma obra.
      concurrency: 2,
    });
    this.worker.on('error', (error) => this.logger.warn(`Erro na fila de informações: ${error.message}`));
    const run = () =>
      void this.maintain().catch((error: unknown) =>
        this.logger.warn(`Manutenção do TMDB falhou: ${(error as Error).message}`),
      );
    this.timers = [setTimeout(run, 10_000), setInterval(run, HOUR)];
    for (const timer of this.timers) timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.timers.forEach(clearTimeout);
    // Sem Redis o encerramento normal não termina; o job interrompido é retomado depois.
    await Promise.race([
      this.worker?.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 5000).unref()),
    ]);
    this.connection?.disconnect();
  }

  private async process(queued: Job<QueueData>): Promise<void> {
    const id = queued.data.processingJobId;
    if (!id) return;
    const attempt = queued.attemptsMade + 1;
    const claimed = await this.prisma.processingJob.updateMany({
      where: { id, status: { in: ['QUEUED', 'RUNNING'] } },
      data: { status: 'RUNNING', attempts: attempt, startedAt: new Date(), error: null },
    });
    if (!claimed.count) return;
    const job = await this.prisma.processingJob.findUniqueOrThrow({ where: { id } });
    const payload = (job.payload ?? {}) as { itemId?: string; bulk?: boolean; libraryId?: string; refresh?: boolean };

    const provider = providerOf(job.payload);
    // Só o que o sistema pediu sozinho pode passar para o outro fornecedor.
    const automatic = !payload.bulk && provider === TMDB && !metadataRequest(job.payload);

    try {
      const result = payload.bulk
        ? await this.bulk(job, provider, payload)
        : await this.single(provider, payload.itemId);
      await this.prisma.processingJob.update({
        where: { id },
        data: { status: 'COMPLETED', progress: 100, result, dedupeKey: null, finishedAt: new Date() },
      });
      const { outcome } = result as { outcome?: string };
      if (automatic && outcome !== 'matched') await this.fallback(payload.itemId);
    } catch (error) {
      const known = isSourceError(error) || error instanceof Permanent;
      const permanent =
        error instanceof Permanent || (isSourceError(error) && ['auth', 'not_found'].includes(error.kind));
      const final = permanent || attempt >= (queued.opts.attempts ?? MAX_ATTEMPTS);
      const message = known ? (error as Error).message : 'Falha inesperada ao buscar informações.';
      this.logger.warn(`Job de informações ${id} falhou (${attempt}): ${(error as Error).message}`);
      await this.prisma.processingJob.update({
        where: { id },
        data: final
          ? { status: 'FAILED', error: message, dedupeKey: null, finishedAt: new Date() }
          : { status: 'QUEUED', error: message },
      });
      if (isSourceError(error) && error.kind !== 'not_found') await this.service(provider).recordError(message);
      // Com um pedido mais novo na fila, o estado pendente é dele: não pode ser apagado por este.
      if (final && payload.itemId && !(await superseded(this.prisma, job))) {
        await restorePending(this.prisma, payload.itemId, message, provider);
      }
      if (final && automatic) await this.fallback(payload.itemId);
      throw permanent ? new UnrecoverableError(message) : error;
    }
  }

  private async enricher(provider: MetadataProvider): Promise<Enricher> {
    const client = provider === TVMAZE ? null : await this.tmdb.connect();
    const show = provider === TVMAZE ? await this.tvmaze!.connect() : null;
    if (show) return new Enricher(this.prisma, tvmazeSource(show, this.env.cacheDir));
    if (client) return new Enricher(this.prisma, tmdbSource(client, this.env.cacheDir));
    throw notReady(provider);
  }

  private async single(provider: MetadataProvider, itemId: string | undefined): Promise<Prisma.InputJsonValue> {
    if (!itemId) throw new Permanent('Dados do job inválidos.');
    const outcome = await (await this.enricher(provider)).run(itemId);
    if (outcome === 'matched') await this.service(provider).recordError(null);
    return { outcome } satisfies TmdbItemJobResult;
  }

  /**
   * O TMDB não vinculou uma série num pedido automático: o TVmaze tenta, se o automático dele
   * estiver ligado. Uma falha aqui não muda o resultado do job do TMDB.
   */
  private async fallback(itemId: string | undefined): Promise<void> {
    if (!itemId) return;
    try {
      if (!(await readTmdbPreferences(this.prisma, TVMAZE)).autoEnrich) return;
      const item = await this.prisma.mediaItem.findUnique({
        where: { id: itemId },
        select: { type: true, externalMetadata: { select: { provider: true, payload: true } } },
      });
      if (item?.type !== 'SERIES' || item.externalMetadata.some(holds)) return;
      await this.queue.enqueue({ type: 'METADATA', targetId: itemId, payload: { itemId, provider: TVMAZE } });
    } catch (error) {
      this.logger.warn(`TVmaze não enfileirado (${itemId}): ${(error as Error).message}`);
    }
  }

  private async bulk(
    job: ProcessingJob,
    provider: MetadataProvider,
    { libraryId, refresh }: { libraryId?: string | null; refresh?: boolean },
  ): Promise<Prisma.InputJsonValue> {
    const items = await this.prisma.mediaItem.findMany({
      where: { ...(libraryId ? { libraryId } : {}), ...(provider === TVMAZE ? { type: 'SERIES' as const } : {}) },
      select: {
        id: true,
        type: true,
        title: true,
        library: { select: { type: true } },
        externalMetadata: { select: { provider: true, externalId: true, payload: true, fetchedAt: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const targets = items.filter((item) => {
      // Vinculada ao outro fornecedor: o lote não toca.
      if (heldElsewhere(item.externalMetadata, provider)) return false;
      const row = item.externalMetadata.find((entry) => entry.provider === provider);
      const { status } = readPayload(row);
      // PENDING já tem o próprio job; UNLINKED foi decisão do usuário.
      if (status === 'UNLINKED' || status === 'PENDING') return false;
      if (status === 'MATCHED') return refresh === true;
      return Boolean(linkOf(row?.externalId)) || eligible(item);
    });

    const counters = { matched: 0, ambiguous: 0, notFound: 0, skipped: 0, failed: 0 };
    let consecutive = 0;
    let reported = 0;
    for (const [index, item] of targets.entries()) {
      // Lido a cada obra: consentimento retirado ou credencial trocada valem na hora.
      const enricher = await this.enricher(provider);
      try {
        counters[await enricher.run(item.id, { retry: true })] += 1;
        consecutive = 0;
      } catch (error) {
        if (error instanceof TmdbError && error.kind === 'auth') throw error;
        if (isSourceError(error) && error.kind !== 'not_found' && ++consecutive >= GIVE_UP_AFTER) throw error;
        counters.failed += 1;
        this.logger.warn(`Informações não obtidas (${item.id}): ${(error as Error).message}`);
      }
      const percent = Math.floor(((index + 1) / targets.length) * 99);
      if (percent !== reported) {
        reported = percent;
        await this.prisma.processingJob.update({ where: { id: job.id }, data: { progress: percent } });
      }
    }
    return { total: targets.length, ...counters } satisfies TmdbBulkJobResult;
  }

  /** Retoma pedidos perdidos, renova ou expira o cache e repõe imagens apagadas. */
  async maintain(): Promise<void> {
    if (this.maintaining) return;
    this.maintaining = true;
    try {
      await this.republish();
      await this.releasePending();
      if (await this.tmdb.connect()) await this.renew();
      if (await this.tvmaze?.connect()) await this.restoreImages();
      await this.expire();
      await removeStalePreviews(this.env.cacheDir);
      await removeStalePreviews(this.env.cacheDir, TVMAZE_PREVIEWS);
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
      },
      take: 500,
    });
    for (const job of active) {
      // Os do motor têm fila própria e são repostos pelo processador dele.
      if (isEngineJob(job.payload)) continue;
      const queued = await this.queue.metadata.getJob(job.id);
      if (!queued) await publishJob(this.queue.metadata, job);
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
      where: { provider: { in: PROVIDERS }, payload: { path: ['status'], equals: 'PENDING' } },
      select: { mediaItemId: true, provider: true, payload: true },
    });
    for (const row of rows) {
      // Recém-criado: o job pode ainda estar sendo gravado.
      const since = readPayload(row).pendingAt;
      if (since && Date.now() - Date.parse(since) < 60_000) continue;
      const active = await this.prisma.processingJob.findMany({
        where: { type: 'METADATA', targetId: row.mediaItemId, status: { in: ['QUEUED', 'RUNNING'] } },
        select: { payload: true },
      });
      if (!active.some((job) => !isEngineJob(job.payload) && providerOf(job.payload) === row.provider)) {
        const provider = row.provider as MetadataProvider;
        await restorePending(this.prisma, row.mediaItemId, 'O pedido não foi processado.', provider);
      }
    }
  }

  private async renew(): Promise<void> {
    const due = await this.prisma.externalMetadata.findMany({
      where: {
        provider: TMDB,
        OR: [
          { payload: { path: ['status'], equals: 'MATCHED' }, fetchedAt: { lt: new Date(Date.now() - REFRESH_AFTER) } },
          // Expirado, mas com o identificador guardado: volta assim que houver conexão.
          { payload: { path: ['status'], equals: 'NONE' }, externalId: { not: '' } },
        ],
      },
      select: { mediaItemId: true, mediaItem: { select: { externalMetadata: true } } },
      orderBy: { fetchedAt: 'asc' },
      take: BATCH,
    });
    // Expirada no TMDB e hoje vinculada a outro fornecedor: não há o que renovar.
    const free = due.filter((row) => !heldElsewhere(row.mediaItem.externalMetadata, TMDB));
    const items = new Set(free.map((row) => row.mediaItemId));
    for (const id of await this.missingImages(TMDB_IMAGES)) items.add(id);
    for (const id of items) {
      await this.queue.enqueue({ type: 'METADATA', targetId: id, payload: { itemId: id } });
    }
  }

  /** Os dados do TVmaze não vencem: só as imagens apagadas do cache voltam a ser baixadas. */
  private async restoreImages(): Promise<void> {
    for (const itemId of await this.missingImages(TVMAZE_IMAGES)) {
      await this.queue.enqueue({ type: 'METADATA', targetId: itemId, payload: { itemId, provider: TVMAZE } });
    }
  }

  private async missingImages(folder: string): Promise<string[]> {
    const rows = await this.prisma.artwork.findMany({
      where: { localPath: { startsWith: `${folder}/` } },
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
      const present = await stat(path.join(this.env.cacheDir, row.localPath!)).catch(() => null);
      if (present) continue;
      const owner =
        row.mediaItemId ??
        row.season?.seriesId ??
        row.episode?.season.seriesId ??
        row.person?.credits[0]?.mediaItemId;
      if (owner) owners.add(owner);
      if (owners.size >= BATCH) break;
    }
    return [...owners];
  }

  private async expire(): Promise<void> {
    const rows = await this.prisma.externalMetadata.findMany({
      where: { provider: TMDB, fetchedAt: { lt: new Date(Date.now() - EXPIRE_AFTER) } },
      select: { mediaItemId: true, payload: true },
    });
    for (const row of rows) {
      const { applied, rating, status } = readPayload(row);
      if (status === 'UNLINKED') continue;
      if (status === 'MATCHED' || rating || Object.keys(applied).length) {
        await detach(this.prisma, row.mediaItemId, 'NONE');
      }
    }
  }
}
