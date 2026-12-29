/** Configuração do TVmaze: consentimento próprio, teste de conexão e reprocessamento em lote. */
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { readTmdbPreferences, TVMAZE, type TmdbPreferences } from '@nexora/catalog';
import {
  TVMAZE_ATTRIBUTION,
  type SessionUser,
  type TmdbJobRef,
  type TmdbMatchStatus,
  type TmdbTestResult,
  type TvmazeSettings,
} from '@nexora/shared';
import { RateLimiter } from '../auth/rate-limit';
import { visibleLibraries } from '../core/access';
import { AuditService } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { AppError, badRequest, conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import { TvmazeClient, TvmazeError, type ShowCache } from './client';

const BULK = 'bulk';

export const tooManyTvmaze = () =>
  new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TVMAZE_RATE_LIMITED', 'Muitas requisições. Aguarde um instante.');

@Injectable()
export class TvmazeService {
  private readonly tests = new RateLimiter(10, 60_000);
  private readonly shows: ShowCache = new Map();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
  ) {}

  private preferences() {
    return readTmdbPreferences(this.prisma, TVMAZE);
  }

  /** null sem consentimento: nesse caso nada sai do servidor. */
  async connect(): Promise<TvmazeClient | null> {
    if (!(await this.preferences()).consent) return null;
    return new TvmazeClient({ testUrl: this.env.tvmazeTestUrl, cache: this.shows });
  }

  async ready(): Promise<boolean> {
    return (await this.preferences()).consent;
  }

  async client(): Promise<TvmazeClient> {
    const client = await this.connect();
    if (!client) throw conflict('TVMAZE_NOT_READY', 'Autorize o envio de dados ao TVmaze.');
    return client;
  }

  /** Mescla sob trava: o processamento grava erros enquanto o administrador muda as opções. */
  private async patch(change: (current: TmdbPreferences) => Partial<TmdbPreferences>): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nexora.tvmaze.settings'))`;
      const current = await readTmdbPreferences(tx, TVMAZE);
      const value = { ...current, ...change(current) };
      await tx.serverSetting.upsert({ where: { key: TVMAZE }, create: { key: TVMAZE, value }, update: { value } });
    });
  }

  async recordError(lastError: string | null): Promise<void> {
    if ((await this.preferences()).lastError === lastError) return;
    await this.patch(() => ({ lastError }));
  }

  async settings(): Promise<TvmazeSettings> {
    const [preferences, total, active] = await Promise.all([
      this.preferences(),
      this.prisma.mediaItem.count({ where: { type: 'SERIES' } }),
      this.prisma.processingJob.findUnique({ where: { dedupeKey: `METADATA:${TVMAZE}:${BULK}` } }),
    ]);
    const count = (status: TmdbMatchStatus) =>
      this.prisma.externalMetadata.count({
        where: { provider: TVMAZE, payload: { path: ['status'], equals: status } },
      });
    const [matched, ambiguous, notFoundCount, unlinked, pending] = await Promise.all(
      (['MATCHED', 'AMBIGUOUS', 'NOT_FOUND', 'UNLINKED', 'PENDING'] as const).map(count),
    );
    return {
      consent: preferences.consent,
      consentedAt: preferences.consentedAt,
      autoEnrich: preferences.autoEnrich,
      ready: preferences.consent,
      lastError: preferences.lastError,
      counts: {
        total,
        matched: matched!,
        ambiguous: ambiguous!,
        notFound: notFoundCount!,
        unlinked: unlinked!,
        pending: pending!,
      },
      activeJob:
        active && (active.status === 'QUEUED' || active.status === 'RUNNING')
          ? { jobId: active.id, status: active.status, progress: active.progress }
          : null,
      attribution: TVMAZE_ATTRIBUTION,
    };
  }

  async update(
    input: { consent?: boolean; autoEnrich?: boolean },
    user: SessionUser,
    ip?: string,
  ): Promise<TvmazeSettings> {
    await this.patch((current) => {
      const consent = input.consent ?? current.consent;
      if (input.autoEnrich && !consent) {
        throw badRequest('TVMAZE_CONSENT_REQUIRED', 'Autorize o envio de dados ao TVmaze antes de ligar o automático.');
      }
      return {
        consent,
        consentedAt: consent ? (current.consentedAt ?? new Date().toISOString()) : null,
        consentedBy: consent ? (current.consentedBy ?? user.id) : null,
        autoEnrich: consent && (input.autoEnrich ?? current.autoEnrich),
      };
    });
    await this.audit.record({ action: 'tvmaze.settings_updated', userId: user.id, ip, details: { ...input } });
    return this.settings();
  }

  async test(user: SessionUser): Promise<TmdbTestResult> {
    if (!this.tests.hit(user.id)) throw tooManyTvmaze();
    const client = await this.client();
    try {
      await client.check();
    } catch (error) {
      if (!(error instanceof TvmazeError)) throw error;
      await this.recordError(error.message);
      return { ok: false, message: error.message };
    }
    await this.recordError(null);
    return { ok: true, message: 'Conexão com o TVmaze confirmada.' };
  }

  async reprocess(
    input: { libraryId?: string; refresh?: boolean },
    user: SessionUser,
    ip?: string,
  ): Promise<TmdbJobRef> {
    await this.client();
    if (input.libraryId) {
      const found = await this.prisma.library.count({ where: { id: input.libraryId, ...visibleLibraries(user) } });
      if (!found) throw notFound('Biblioteca não encontrada.');
    }
    const details = { libraryId: input.libraryId ?? null, refresh: input.refresh === true };
    const { job, created } = await this.queue.enqueue({
      type: 'METADATA',
      targetId: BULK,
      payload: { bulk: true, provider: TVMAZE, ...details },
    });
    if (created) await this.audit.record({ action: 'tvmaze.reprocess_requested', userId: user.id, ip, details });
    return { jobId: job.id, status: job.status };
  }
}
