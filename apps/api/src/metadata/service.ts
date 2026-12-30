/** Camada de API do motor: painel, pedidos por obra e o estado pendente de um pedido. */
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  enqueueArtworkJob,
  isManualEngineRequest,
  METADATA_IMAGES,
  readTmdbPreferences,
  TVMAZE,
} from '@nexora/catalog';
import type { Prisma, PrismaClient, ProcessingJob } from '@nexora/database';
import {
  ENGINE_PROVIDERS,
  type EngineDashboard,
  type EngineGrouping,
  type EngineItemMetadata,
  type EngineItemState,
  type EngineJobRef,
  type EngineMatchStatus,
  type EngineProviderId,
  type EngineSearchResponse,
  type EngineSettingsUpdate,
  type EngineTestResult,
  type SessionUser,
} from '@nexora/shared';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { RateLimiter } from '../auth/rate-limit';
import { visibleItems, visibleLibraries } from '../core/access';
import { AuditService } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { AppError, badRequest, conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import { CREDENTIAL_SETTING } from '../tmdb/credentials';
import { lockTmdb } from '../tmdb/state';
import { cacheStats } from './cache-store';
import { MetadataEngine } from './engine';
import { engineError } from './errors';
import { createProviderHttp } from './http';
import { ENGINE_PREVIEWS, ENGINE_USER_AGENT } from './images';
import { enginePayload, isEngineProvider, type EnginePayload } from './plan';
import { ENGINE_ADAPTERS } from './providers';
import { publicSettings, readEngineSettings, readEngineState, recordProviderHealth, updateEngineSettings } from './settings';
import { ProviderError } from './types';

export const BULK_TARGET = 'bulk';
const TEST_TIMEOUT_MS = 8_000;

const PROVIDER_IDS: string[] = [...ENGINE_PROVIDERS];
const PREVIEW_FILE = /^[0-9a-f]{32}\.(jpg|png)$/;

/** Payload do `ProcessingJob` do motor. */
export interface EngineJobPayload {
  engine: 'v2';
  mode: 'auto' | 'identify' | 'refresh' | 'grouping' | 'bulk';
  /** Pedido feito pelo sistema, sem estado pendente. */
  automatic?: boolean;
  itemId?: string;
  provider?: EngineProviderId;
  externalId?: string;
  year?: number | null;
  grouping?: EngineGrouping;
  bulk?: boolean;
  libraryId?: string | null;
  refresh?: boolean;
}

// ---------------------------------------------------------------- estado pendente

const engineWhere = (itemId: string) => ({ mediaItemId: itemId, provider: { in: PROVIDER_IDS } });
const asJson = (payload: EnginePayload) => payload as unknown as Prisma.InputJsonValue;
const payloadOf = (row: { payload: Prisma.JsonValue }) =>
  enginePayload((row.payload ?? {}) as unknown as Partial<EnginePayload>);

async function primaryEngineRow(db: Pick<Prisma.TransactionClient, 'externalMetadata'>, itemId: string) {
  const rows = await db.externalMetadata.findMany({ where: engineWhere(itemId) });
  return rows
    .map((row) => ({ ...row, data: payloadOf(row) }))
    .find((row) => row.data.role === 'primary');
}

/** Vinculada, ou com uma atualização pendente sobre um vínculo que continua valendo. */
const isLinked = (payload: EnginePayload) =>
  payload.status === 'MATCHED' || (payload.status === 'PENDING' && payload.previousStatus === 'MATCHED');

/**
 * Marca a obra como aguardando um pedido, preservando o vínculo atual. `allow` decide sob a trava;
 * devolve false sem gravar nada.
 */
export async function markEnginePending(
  prisma: PrismaClient,
  itemId: string,
  {
    provider,
    requested,
    allow,
  }: {
    provider?: EngineProviderId;
    requested: string | null;
    allow?: (row: { fetchedAt: Date; data: EnginePayload } | undefined) => boolean;
  },
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockTmdb(tx, itemId);
    // Uma obra tem uma só linha primária: o pedido para outro provedor é marcado nela.
    const row = await primaryEngineRow(tx, itemId);
    if (allow && !allow(row)) return false;
    const target = (row?.provider as EngineProviderId | undefined) ?? provider;
    if (!target) throw engineError('METADATA_NOT_LINKED');

    let current = row?.data;
    if (!current) {
      const item = await tx.mediaItem.findUnique({
        where: { id: itemId },
        select: { type: true, library: { select: { type: true } } },
      });
      if (!item) throw engineError('METADATA_NOT_FOUND');
      const anime = item.library.type === 'ANIME' || ENGINE_ADAPTERS[target].kinds.every((kind) => kind === 'anime');
      current = enginePayload({ engineKind: item.type !== 'SERIES' ? 'movie' : anime ? 'anime' : 'series' });
    }
    const payload = asJson({
      ...current,
      role: 'primary',
      status: 'PENDING',
      previousStatus: current.status === 'PENDING' ? current.previousStatus : current.status,
      pendingAt: new Date().toISOString(),
      requested,
      error: null,
    });
    await tx.externalMetadata.upsert({
      where: { mediaItemId_provider: { mediaItemId: itemId, provider: target } },
      create: { mediaItemId: itemId, provider: target, externalId: '', payload },
      update: { payload },
    });
    return true;
  });
}

/** O pedido pendente não vai acontecer: volta ao estado anterior, guardando o motivo. */
export async function restoreEnginePending(
  prisma: PrismaClient,
  itemId: string,
  message: string | null,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockTmdb(tx, itemId);
    const row = await primaryEngineRow(tx, itemId);
    if (!row || row.data.status !== 'PENDING') return;
    const status: EngineMatchStatus = row.data.previousStatus ?? 'NONE';
    await tx.externalMetadata.update({
      where: { mediaItemId_provider: { mediaItemId: itemId, provider: row.provider } },
      data: {
        payload: asJson({
          ...row.data,
          status,
          previousStatus: null,
          pendingAt: null,
          requested: null,
          error: message,
        }),
      },
    });
  });
}

/** Há um pedido manual mais novo para a obra? Então o estado pendente é dele. */
export async function engineSuperseded(
  db: Pick<Prisma.TransactionClient, 'processingJob'>,
  job: { id: string; targetId: string | null; createdAt: Date },
): Promise<boolean> {
  const newer = await db.processingJob.findMany({
    where: {
      type: 'METADATA',
      targetId: job.targetId,
      id: { not: job.id },
      createdAt: { gt: job.createdAt },
      status: { in: ['QUEUED', 'RUNNING'] },
      payload: { path: ['engine'], equals: 'v2' },
    },
    select: { payload: true },
  });
  return newer.some((other) => isManualEngineRequest(other.payload));
}

async function folderBytes(directory: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) total += await folderBytes(target);
    else if (entry.isFile()) total += (await stat(target).catch(() => null))?.size ?? 0;
  }
  return total;
}

const tooMany = () =>
  new AppError(HttpStatus.TOO_MANY_REQUESTS, 'METADATA_RATE_LIMITED', 'Muitas requisições. Aguarde um instante.');

// ---------------------------------------------------------------- serviço

@Injectable()
export class MetadataService {
  readonly engine: MetadataEngine;
  private readonly logger = new Logger(MetadataService.name);
  private readonly tests = new RateLimiter(10, 60_000);
  private readonly searches = new RateLimiter(30, 60_000);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
  ) {
    this.engine = new MetadataEngine({
      prisma,
      cacheDir: env.cacheDir,
      adapters: ENGINE_ADAPTERS,
      testUrls: env.metadataTestUrls,
    });
  }

  // ------------------------------------------------------------ painel

  async dashboard(): Promise<EngineDashboard> {
    const state = await readEngineState(this.prisma);
    const rows = (status: EngineMatchStatus) =>
      this.prisma.externalMetadata.count({
        where: {
          provider: { in: PROVIDER_IDS },
          AND: [
            { payload: { path: ['role'], equals: 'primary' } },
            { payload: { path: ['status'], equals: status } },
          ],
        },
      });
    const [total, identified, pending, ambiguous, notFoundCount, episodes, movies, job, cache, sizes] =
      await Promise.all([
        this.prisma.mediaItem.count(),
        rows('MATCHED'),
        rows('PENDING'),
        rows('AMBIGUOUS'),
        rows('NOT_FOUND'),
        this.prisma.episode.count({ where: { artwork: { none: { type: 'THUMBNAIL' } } } }),
        this.prisma.mediaItem.count({ where: { type: 'MOVIE', artwork: { none: { type: 'POSTER' } } } }),
        this.prisma.processingJob.findFirst({
          where: {
            type: 'METADATA',
            status: { in: ['QUEUED', 'RUNNING'] },
            payload: { path: ['engine'], equals: 'v2' },
          },
          orderBy: { createdAt: 'desc' },
        }),
        cacheStats(this.prisma),
        Promise.all(
          [...METADATA_IMAGES, ENGINE_PREVIEWS].map((folder) => folderBytes(path.join(this.env.cacheDir, folder))),
        ),
      ]);
    const [tmdb, tvmaze, credential] = await Promise.all([
      readTmdbPreferences(this.prisma),
      readTmdbPreferences(this.prisma, TVMAZE),
      this.env.tmdbCredential
        ? Promise.resolve(true)
        : this.prisma.serverSetting.findUnique({ where: { key: CREDENTIAL_SETTING } }).then(Boolean),
    ]);
    const settings = publicSettings(state);
    return {
      settings,
      providers: ENGINE_PROVIDERS.map((provider) => {
        const health = state.health[provider] ?? {
          provider,
          state: 'unknown' as const,
          checkedAt: null,
          lastSuccessAt: null,
          lastError: null,
          rateLimitedUntil: null,
        };
        return settings.providers[provider].enabled ? health : { ...health, state: 'disabled' as const };
      }),
      stats: {
        total,
        identified,
        pending,
        unmatched: ambiguous + notFoundCount,
        missingImages: episodes + movies,
      },
      legacy: {
        tvmaze: { consent: tvmaze.consent, autoEnrich: tvmaze.autoEnrich },
        tmdb: { configured: credential, consent: tmdb.consent, autoEnrich: tmdb.autoEnrich },
      },
      activeJob: job && { id: job.id, status: job.status, progress: job.progress, result: job.result },
      cache: { ...cache, imagesBytes: sizes.reduce((sum, size) => sum + size, 0) },
      lastSyncAt: state.lastSyncAt,
      errors: state.errors,
    };
  }

  async updateSettings(input: EngineSettingsUpdate, user: SessionUser, ip?: string): Promise<EngineDashboard> {
    await updateEngineSettings(this.prisma, input, { actorId: user.id });
    await this.audit.record({
      action: 'metadata.settings_updated',
      userId: user.id,
      ip,
      details: { fields: Object.entries(input).filter(([, value]) => value !== undefined).map(([key]) => key) },
    });
    return this.dashboard();
  }

  private async consented() {
    const settings = await readEngineSettings(this.prisma);
    if (!settings.consent) throw engineError('METADATA_CONSENT_REQUIRED');
    return settings;
  }

  async test(user: SessionUser): Promise<EngineTestResult> {
    if (!this.tests.hit(user.id)) throw tooMany();
    const settings = await this.consented();
    const enabled = ENGINE_PROVIDERS.filter((id) => settings.providers[id].enabled);
    const results = await Promise.all(
      enabled.map(async (id) => {
        const adapter = ENGINE_ADAPTERS[id];
        const movie = adapter.kinds.includes('movie');
        // Sem cache: o que se quer saber é se o provedor responde agora.
        const http = createProviderHttp(adapter, {
          userAgent: ENGINE_USER_AGENT,
          timeoutMs: TEST_TIMEOUT_MS,
          maxAttempts: 1,
          testBaseUrl: this.env.metadataTestUrls?.[id],
        });
        try {
          await adapter.search(http, {
            title: movie ? 'Cidade de Deus' : 'One Piece',
            year: null,
            kind: movie ? 'movie' : 'anime',
            language: settings.language,
            fallbackLanguage: settings.fallbackLanguage,
          });
          await recordProviderHealth(this.prisma, id, { ok: true }).catch(() => undefined);
          return [id, true] as const;
        } catch (error) {
          const message = error instanceof ProviderError ? error.message : 'Falha inesperada ao falar com o provedor.';
          this.logger.warn(`Teste do provedor ${id} falhou: ${(error as Error).message}`);
          await recordProviderHealth(this.prisma, id, { ok: false, error: message }).catch(() => undefined);
          return [id, false] as const;
        }
      }),
    );
    const answered = results.filter(([, ok]) => ok).length;
    return {
      ok: answered > 0,
      message: `${answered} de ${results.length} provedores responderam.`,
      providers: Object.fromEntries(results),
    };
  }

  async reprocess(
    input: { libraryId?: string; refresh?: boolean },
    user: SessionUser,
    ip?: string,
  ): Promise<EngineJobRef> {
    await this.consented();
    if (input.libraryId) {
      const found = await this.prisma.library.count({ where: { id: input.libraryId, ...visibleLibraries(user) } });
      if (!found) throw notFound('Biblioteca não encontrada.');
    }
    const details = { libraryId: input.libraryId ?? null, refresh: input.refresh === true };
    const { job, created } = await this.queue.enqueue({
      type: 'METADATA',
      targetId: BULK_TARGET,
      payload: { engine: 'v2', bulk: true, mode: 'bulk', ...details },
    });
    if (created) await this.audit.record({ action: 'metadata.reprocess', userId: user.id, ip, details });
    return { jobId: job.id, status: job.status };
  }

  // ------------------------------------------------------------ por obra

  private async item(id: string, user: SessionUser) {
    const item = await this.prisma.mediaItem.findFirst({
      where: { id, ...visibleItems(user) },
      select: { id: true, type: true },
    });
    if (!item) throw notFound('Mídia não encontrada.');
    return item;
  }

  private record(action: string, itemId: string, user: SessionUser, ip?: string, details?: Prisma.InputJsonValue) {
    return this.audit.record({
      action,
      userId: user.id,
      ip,
      targetType: 'MediaItem',
      targetId: itemId,
      ...(details === undefined ? {} : { details }),
    });
  }

  async itemMetadata(itemId: string, user: SessionUser): Promise<EngineItemMetadata> {
    await this.item(itemId, user);
    const [state, history] = await Promise.all([this.engine.getState(itemId), this.engine.getHistory(itemId)]);
    return { state, history };
  }

  async search(
    itemId: string,
    user: SessionUser,
    input: { query?: string; year?: number; ignoreYear?: 'true' | 'false'; provider?: EngineProviderId },
  ): Promise<EngineSearchResponse> {
    await this.item(itemId, user);
    if (!this.searches.hit(user.id)) throw tooMany();
    return this.engine.search(itemId, { ...input, ignoreYear: input.ignoreYear === 'true' });
  }

  async identify(
    itemId: string,
    user: SessionUser,
    input: { provider: EngineProviderId; externalId: string; year?: number; grouping?: EngineGrouping },
    ip?: string,
  ): Promise<EngineJobRef> {
    const item = await this.item(itemId, user);
    const settings = await this.consented();
    const { provider, externalId, year, grouping } = input;
    if (!settings.providers[provider].enabled) throw engineError('METADATA_PROVIDER_UNAVAILABLE');
    const kinds = ENGINE_ADAPTERS[provider].kinds;
    const supported =
      item.type === 'SERIES' ? kinds.includes('series') || kinds.includes('anime') : kinds.includes('movie');
    if (!supported) throw engineError('METADATA_PROVIDER_UNSUPPORTED');

    const requested = `${provider}:${externalId}${grouping ? `:${grouping}` : ''}`;
    await markEnginePending(this.prisma, itemId, { provider, requested });
    const job = await this.request(itemId, { mode: 'identify', provider, externalId, year, grouping });
    await this.record('metadata.identified', itemId, user, ip, { link: requested });
    return job;
  }

  refresh(itemId: string, user: SessionUser, ip?: string): Promise<EngineJobRef> {
    return this.relink(itemId, user, undefined, ip);
  }

  grouping(itemId: string, grouping: EngineGrouping, user: SessionUser, ip?: string): Promise<EngineJobRef> {
    return this.relink(itemId, user, grouping, ip);
  }

  private async relink(
    itemId: string,
    user: SessionUser,
    grouping: EngineGrouping | undefined,
    ip?: string,
  ): Promise<EngineJobRef> {
    await this.item(itemId, user);
    await this.consented();
    const marked = await markEnginePending(this.prisma, itemId, {
      requested: null,
      allow: (row) => row !== undefined && isLinked(row.data),
    });
    if (!marked) throw engineError('METADATA_NOT_LINKED');
    const job = await this.request(itemId, grouping ? { mode: 'grouping', grouping } : { mode: 'refresh' });
    await this.record(
      grouping ? 'metadata.grouping_changed' : 'metadata.refreshed',
      itemId,
      user,
      ip,
      grouping ? { grouping } : undefined,
    );
    return job;
  }

  /** A obra já está pendente; sem job, volta ao que era. */
  private async request(
    itemId: string,
    payload: Omit<EngineJobPayload, 'engine' | 'itemId'>,
  ): Promise<EngineJobRef> {
    try {
      const { job } = await this.queue.enqueue({
        type: 'METADATA',
        targetId: itemId,
        payload: { engine: 'v2', itemId, ...payload } as unknown as Prisma.InputJsonValue,
      });
      return { jobId: job.id, status: job.status };
    } catch (error) {
      await restoreEnginePending(this.prisma, itemId, null);
      throw error;
    }
  }

  /** Repetir um pedido manual pela tela de jobs: só se nada mudou na obra desde então. */
  async retryEngine(job: ProcessingJob): Promise<{ job: ProcessingJob }> {
    const payload = job.payload as unknown as EngineJobPayload;
    const itemId = job.targetId!;
    await this.consented();
    const stale = () =>
      conflict('JOB_NOT_RETRYABLE', 'A obra mudou depois deste pedido. Refaça o pedido na página da obra.');
    if (!(await this.prisma.mediaItem.count({ where: { id: itemId } }))) throw stale();
    if (await engineSuperseded(this.prisma, job)) throw stale();
    const marked = await markEnginePending(this.prisma, itemId, {
      provider: payload.provider,
      requested: payload.externalId ? `${payload.provider}:${payload.externalId}` : null,
      // Pendente: outro pedido em andamento. Data mais nova: vinculada ou desvinculada depois.
      allow: (row) =>
        row
          ? row.data.status !== 'PENDING' &&
            row.fetchedAt.getTime() <= job.createdAt.getTime() &&
            (payload.mode === 'identify' || isLinked(row.data))
          : payload.mode === 'identify',
    });
    if (!marked) throw stale();
    try {
      return await this.queue.enqueue({
        type: 'METADATA',
        targetId: itemId,
        payload: job.payload as Prisma.InputJsonValue,
      });
    } catch (error) {
      await restoreEnginePending(this.prisma, itemId, job.error);
      throw error;
    }
  }

  async unlink(itemId: string, user: SessionUser, ip?: string): Promise<void> {
    await this.item(itemId, user);
    await this.engine.unlink(itemId);
    await this.cancelQueued(itemId);
    await this.thumbnails(itemId, { OR: [{ mediaItemId: itemId }, { episode: { season: { seriesId: itemId } } }] });
    await this.record('metadata.unlinked', itemId, user, ip);
  }

  /** Um pedido ainda na fila refaria o vínculo que acabou de ser desfeito. */
  private async cancelQueued(itemId: string): Promise<void> {
    const where = {
      type: 'METADATA' as const,
      targetId: itemId,
      status: 'QUEUED' as const,
      payload: { path: ['engine'], equals: 'v2' },
    };
    for (const { id } of await this.prisma.processingJob.findMany({ where, select: { id: true } })) {
      await this.prisma.processingJob.updateMany({
        where: { id, status: 'QUEUED' },
        data: { status: 'CANCELLED', dedupeKey: null, finishedAt: new Date() },
      });
      await this.queue.remove(id);
    }
  }

  /** Refaz do vídeo as miniaturas dos arquivos dessas versões. Uma falha não desfaz o que já foi feito. */
  private async thumbnails(itemId: string, where: Prisma.MediaVersionWhereInput): Promise<number> {
    const versions = await this.prisma.mediaVersion.findMany({ where, select: { files: { select: { id: true } } } });
    let queued = 0;
    try {
      for (const file of versions.flatMap((version) => version.files)) {
        await enqueueArtworkJob(this.prisma, this.queue.jobs, file.id, true);
        queued += 1;
      }
    } catch (error) {
      // O próximo scan completa o que faltar.
      this.logger.warn(`Miniaturas não enfileiradas (${itemId}): ${(error as Error).message}`);
    }
    return queued;
  }

  private async episodeOf(itemId: string, episodeId: string): Promise<void> {
    const found = await this.prisma.episode.count({ where: { id: episodeId, season: { seriesId: itemId } } });
    if (!found) throw notFound('Episódio não encontrado.');
  }

  async regenerateThumbnails(
    itemId: string,
    input: { episodeId?: string },
    user: SessionUser,
    ip?: string,
  ): Promise<{ queued: number }> {
    await this.item(itemId, user);
    const { episodeId } = input;
    if (episodeId) await this.episodeOf(itemId, episodeId);
    const queued = await this.thumbnails(
      itemId,
      episodeId ? { episodeId } : { OR: [{ mediaItemId: itemId }, { episode: { season: { seriesId: itemId } } }] },
    );
    await this.record('metadata.thumbnails_regenerated', itemId, user, ip, { episodeId: episodeId ?? null, queued });
    return { queued };
  }

  /**
   * Tira uma imagem baixada pelo motor. O arquivo fica no cache (outras obras podem usá-lo) e a arte
   * tirada do vídeo não é tocada.
   */
  async removeImage(
    itemId: string,
    input: { kind: 'poster' | 'backdrop' | 'still'; episodeId?: string },
    user: SessionUser,
    ip?: string,
  ): Promise<{ removed: number }> {
    await this.item(itemId, user);
    const { kind, episodeId } = input;
    let owner: Prisma.ArtworkWhereInput = { mediaItemId: itemId, type: kind === 'poster' ? 'POSTER' : 'BACKDROP' };
    if (kind === 'still') {
      if (!episodeId) throw badRequest('METADATA_INVALID_INPUT', 'Informe o episódio.');
      await this.episodeOf(itemId, episodeId);
      owner = { episodeId, type: 'THUMBNAIL' };
    }
    const { count } = await this.prisma.artwork.deleteMany({
      where: { ...owner, OR: METADATA_IMAGES.map((folder) => ({ localPath: { startsWith: `${folder}/` } })) },
    });
    await this.record('metadata.image_removed', itemId, user, ip, {
      kind,
      ...(kind === 'still' ? { episodeId } : {}),
      removed: count,
    });
    return { removed: count };
  }

  async restore(
    itemId: string,
    historyId: string,
    user: SessionUser,
    ip?: string,
  ): Promise<{ state: EngineItemState | null }> {
    await this.item(itemId, user);
    const state = await this.engine.restoreHistory(itemId, historyId);
    await this.record('metadata.restored', itemId, user, ip, { historyId });
    return { state };
  }

  /** Miniatura de um resultado de busca: só o que o motor gravou, nunca um caminho do cliente. */
  async previewFile(provider: string, file: string): Promise<string> {
    const missing = () => notFound('Imagem não encontrada.');
    if (!isEngineProvider(provider) || !PREVIEW_FILE.test(file)) throw missing();
    const target = path.join(this.env.cacheDir, ENGINE_PREVIEWS, provider, file);
    if (!(await stat(target).catch(() => null))?.isFile()) throw missing();
    return target;
  }
}
