/** Configuração da integração: credencial, consentimento e reprocessamento em lote. */
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { readTmdbPreferences, TMDB, type TmdbPreferences } from '@nexora/catalog';
import {
  TMDB_ATTRIBUTION,
  TMDB_LANGUAGE,
  type SessionUser,
  type TmdbJobRef,
  type TmdbMatchStatus,
  type TmdbSettings,
  type TmdbTestResult,
} from '@nexora/shared';
import { RateLimiter } from '../auth/rate-limit';
import { visibleLibraries } from '../core/access';
import { AuditService } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { AppError, badRequest, conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import { TmdbClient, TmdbError } from './client';
import { CredentialStore } from './credentials';

export const BULK = 'bulk';

export const tooMany = () =>
  new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TMDB_RATE_LIMITED', 'Muitas requisições. Aguarde um instante.');

@Injectable()
export class TmdbService {
  private readonly store: CredentialStore;
  private readonly tests = new RateLimiter(10, 60_000);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
  ) {
    this.store = new CredentialStore(prisma, env.configDir, env.tmdbCredential);
  }

  /** null sem credencial ou sem consentimento: nesse caso nada sai do servidor. */
  async connect(): Promise<TmdbClient | null> {
    if (!(await readTmdbPreferences(this.prisma)).consent) return null;
    const { value } = await this.store.read();
    return value ? new TmdbClient(value, { testUrl: this.env.tmdbTestUrl }) : null;
  }

  /** Há credencial e consentimento? Não revela nada sobre a credencial. */
  async ready(): Promise<boolean> {
    return (await this.connect()) !== null;
  }

  async client(): Promise<TmdbClient> {
    const client = await this.connect();
    if (!client) {
      throw conflict('TMDB_NOT_READY', 'Configure a credencial do TMDB e autorize o envio de dados.');
    }
    return client;
  }

  /** Mescla sob trava: o processamento grava erros enquanto o administrador muda as opções. */
  private async patch(change: (current: TmdbPreferences) => Partial<TmdbPreferences>): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nexora.tmdb.settings'))`;
      const current = await readTmdbPreferences(tx);
      const value = { ...current, ...change(current) };
      await tx.serverSetting.upsert({ where: { key: TMDB }, create: { key: TMDB, value }, update: { value } });
    });
  }

  async recordError(lastError: string | null): Promise<void> {
    if ((await readTmdbPreferences(this.prisma)).lastError === lastError) return;
    await this.patch(() => ({ lastError }));
  }

  async settings(): Promise<TmdbSettings> {
    const [preferences, credential, total, active] = await Promise.all([
      readTmdbPreferences(this.prisma),
      this.store.read(),
      this.prisma.mediaItem.count(),
      this.prisma.processingJob.findUnique({ where: { dedupeKey: `METADATA:${BULK}` } }),
    ]);
    const count = (status: TmdbMatchStatus) =>
      this.prisma.externalMetadata.count({ where: { provider: TMDB, payload: { path: ['status'], equals: status } } });
    const [matched, ambiguous, notFoundCount, unlinked, pending] = await Promise.all(
      (['MATCHED', 'AMBIGUOUS', 'NOT_FOUND', 'UNLINKED', 'PENDING'] as const).map(count),
    );
    const configured = credential.value !== null;
    return {
      configured,
      source: credential.source,
      credentialType: credential.type,
      credentialUnreadable: credential.unreadable,
      consent: preferences.consent,
      consentedAt: preferences.consentedAt,
      autoEnrich: preferences.autoEnrich,
      ready: configured && preferences.consent,
      language: TMDB_LANGUAGE,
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
      attribution: TMDB_ATTRIBUTION,
    };
  }

  async update(
    input: { consent?: boolean; autoEnrich?: boolean },
    user: SessionUser,
    ip?: string,
  ): Promise<TmdbSettings> {
    await this.patch((current) => {
      const consent = input.consent ?? current.consent;
      if (input.autoEnrich && !consent) {
        throw badRequest('TMDB_CONSENT_REQUIRED', 'Autorize o envio de dados ao TMDB antes de ligar o automático.');
      }
      return {
        consent,
        consentedAt: consent ? (current.consentedAt ?? new Date().toISOString()) : null,
        consentedBy: consent ? (current.consentedBy ?? user.id) : null,
        autoEnrich: consent && (input.autoEnrich ?? current.autoEnrich),
      };
    });
    await this.audit.record({
      action: 'tmdb.settings_updated',
      userId: user.id,
      ip,
      details: { ...input },
    });
    return this.settings();
  }

  private assertPanelCredential(): void {
    if (this.env.tmdbCredential) {
      throw conflict('TMDB_CREDENTIAL_FROM_ENV', 'A credencial vem da configuração do servidor.');
    }
  }

  async saveCredential(value: string, user: SessionUser, ip?: string): Promise<TmdbSettings> {
    this.assertPanelCredential();
    await this.store.save(value);
    await this.recordError(null);
    await this.audit.record({ action: 'tmdb.credential_saved', userId: user.id, ip });
    return this.settings();
  }

  async removeCredential(user: SessionUser, ip?: string): Promise<TmdbSettings> {
    this.assertPanelCredential();
    await this.store.remove();
    await this.recordError(null);
    await this.audit.record({ action: 'tmdb.credential_removed', userId: user.id, ip });
    return this.settings();
  }

  async test(user: SessionUser): Promise<TmdbTestResult> {
    if (!this.tests.hit(user.id)) throw tooMany();
    const client = await this.client();
    try {
      await client.check();
    } catch (error) {
      if (!(error instanceof TmdbError)) throw error;
      await this.recordError(error.message);
      return { ok: false, message: error.message };
    }
    await this.recordError(null);
    return { ok: true, message: 'Conexão com o TMDB confirmada.' };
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
    const { job, created } = await this.queue.enqueue({
      type: 'METADATA',
      targetId: BULK,
      payload: { bulk: true, libraryId: input.libraryId ?? null, refresh: input.refresh === true },
    });
    if (created) {
      await this.audit.record({
        action: 'tmdb.reprocess_requested',
        userId: user.id,
        ip,
        details: { libraryId: input.libraryId ?? null, refresh: input.refresh === true },
      });
    }
    return { jobId: job.id, status: job.status };
  }
}
