/** Correção manual de uma obra: buscar, vincular, atualizar e desvincular. */
import { Inject, Injectable, Logger } from '@nestjs/common';
import { TMDB, versionNeedsArtwork } from '@nexora/catalog';
import {
  TMDB_LANGUAGE,
  type SessionUser,
  type TmdbJobRef,
  type TmdbMediaKind,
  type TmdbSearchResult,
} from '@nexora/shared';
import { RateLimiter } from '../auth/rate-limit';
import { visibleItems } from '../core/access';
import { AuditService } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { badRequest, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import { IMAGE_PATH } from './client';
import { FALLBACK_LANGUAGE, kindOf, toCandidate } from './details';
import { detach } from './enrich';
import { cachePreview } from './images';
import { linkOf, markPending, restorePending } from './state';
import { tooMany, TmdbService } from './tmdb.service';

@Injectable()
export class TmdbItemService {
  private readonly logger = new Logger(TmdbItemService.name);
  private readonly searches = new RateLimiter(60, 60_000);
  private readonly previews = new RateLimiter(300, 60_000);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
    private readonly tmdb: TmdbService,
  ) {}

  private async item(id: string, user: SessionUser) {
    const item = await this.prisma.mediaItem.findFirst({
      where: { id, ...visibleItems(user) },
      include: { externalMetadata: { where: { provider: TMDB } } },
    });
    if (!item) throw notFound('Mídia não encontrada.');
    return item;
  }

  async search(
    id: string,
    user: SessionUser,
    input: { query?: string; year?: number; ignoreYear?: 'true' | 'false' },
  ): Promise<{ results: TmdbSearchResult[] }> {
    const item = await this.item(id, user);
    const client = await this.tmdb.client();
    if (!this.searches.hit(user.id)) throw tooMany();
    const kind = kindOf(item.type);
    const query = input.query?.trim() || item.title;
    // O ano da obra só restringe a busca padrão: um texto digitado sem ano, ou `ignoreYear`, não filtra.
    const year = input.ignoreYear === 'true' ? null : (input.year ?? (input.query ? null : item.year));
    let response = await client.search(kind, query, { year, language: TMDB_LANGUAGE, page: 1 });
    if (!response.results?.length) {
      response = await client.search(kind, query, { year, language: FALLBACK_LANGUAGE, page: 1 });
    }
    return {
      results: (response.results ?? []).map((raw) => {
        const found = toCandidate(raw);
        return {
          tmdbId: found.id,
          mediaType: kind,
          title: found.title,
          originalTitle: found.originalTitle,
          year: found.year,
          overview: found.overview,
          posterUrl:
            found.posterPath && IMAGE_PATH.test(found.posterPath) ? `/api/metadata/preview${found.posterPath}` : null,
        };
      }),
    };
  }

  private async request(id: string, requested: string | null): Promise<TmdbJobRef> {
    await markPending(this.prisma, id, requested);
    try {
      const payload = { itemId: id, requested, requestedAt: new Date().toISOString() };
      const { job } = await this.queue.enqueue({ type: 'METADATA', targetId: id, payload });
      return { jobId: job.id, status: job.status };
    } catch (error) {
      await restorePending(this.prisma, id, null);
      throw error;
    }
  }

  async link(
    id: string,
    input: { tmdbId: number; mediaType: TmdbMediaKind },
    user: SessionUser,
    ip?: string,
  ): Promise<TmdbJobRef> {
    const item = await this.item(id, user);
    if (input.mediaType !== kindOf(item.type)) {
      throw badRequest('TMDB_TYPE_MISMATCH', 'Séries só podem ser vinculadas a séries, e filmes a filmes.');
    }
    await this.tmdb.client();
    const value = `${input.mediaType}:${input.tmdbId}`;
    const job = await this.request(id, value);
    await this.audit.record({
      action: 'tmdb.linked',
      userId: user.id,
      ip,
      targetType: 'MediaItem',
      targetId: id,
      details: { link: value },
    });
    return job;
  }

  async refresh(id: string, user: SessionUser, ip?: string): Promise<TmdbJobRef> {
    const item = await this.item(id, user);
    await this.tmdb.client();
    const row = item.externalMetadata[0];
    const job = await this.request(id, linkOf(row?.externalId) ? row!.externalId : null);
    await this.audit.record({
      action: 'tmdb.refreshed',
      userId: user.id,
      ip,
      targetType: 'MediaItem',
      targetId: id,
    });
    return job;
  }

  async unlink(id: string, user: SessionUser, ip?: string): Promise<void> {
    await this.item(id, user);
    await detach(this.prisma, id, 'UNLINKED');
    await this.restoreThumbnails(id);
    await this.audit.record({ action: 'tmdb.unlinked', userId: user.id, ip, targetType: 'MediaItem', targetId: id });
  }

  /** Sem a arte do TMDB, o que faltar volta a ser gerado do próprio vídeo. */
  private async restoreThumbnails(itemId: string): Promise<void> {
    const versions = await this.prisma.mediaVersion.findMany({
      where: { OR: [{ mediaItemId: itemId }, { episode: { season: { seriesId: itemId } } }] },
      include: { files: { select: { id: true } }, episode: { select: { season: { select: { seriesId: true } } } } },
    });
    const series = new Map<string, boolean>();
    try {
      for (const version of versions) {
        const file = version.files[0];
        if (!file || !(await versionNeedsArtwork(this.prisma, version, this.env.cacheDir, series))) continue;
        await this.queue.enqueue({ type: 'THUMBNAIL', targetId: file.id, payload: { fileId: file.id, force: false } });
      }
    } catch (error) {
      // O próximo scan completa o que faltar.
      this.logger.warn(`Miniaturas não enfileiradas (${itemId}): ${(error as Error).message}`);
    }
  }

  /** Miniatura de um resultado de busca: arquivo do TMDB, nunca uma URL informada pelo cliente. */
  async preview(file: string, user: SessionUser): Promise<string> {
    if (!IMAGE_PATH.test(`/${file}`)) throw notFound('Imagem não encontrada.');
    const client = await this.tmdb.client();
    if (!this.previews.hit(user.id)) throw tooMany();
    return cachePreview(this.env.cacheDir, client, file);
  }
}
