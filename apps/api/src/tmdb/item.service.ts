/** Correção manual de uma obra: buscar, vincular, atualizar e desvincular. */
import { Inject, Injectable } from '@nestjs/common';
import { TMDB } from '@nexora/catalog';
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
import { assertOwnProvider, requestLink, restoreThumbnails } from './link';
import { linkOf } from './state';
import { tooMany, TmdbService } from './tmdb.service';

@Injectable()
export class TmdbItemService {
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
      include: { externalMetadata: true },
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
    assertOwnProvider(item.externalMetadata, TMDB);
    const value = `${input.mediaType}:${input.tmdbId}`;
    const job = await requestLink(this.prisma, this.queue, id, value, TMDB);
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
    assertOwnProvider(item.externalMetadata, TMDB);
    const row = item.externalMetadata.find((entry) => entry.provider === TMDB);
    const requested = row && linkOf(row.externalId) ? row.externalId : null;
    const job = await requestLink(this.prisma, this.queue, id, requested, TMDB);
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
    await restoreThumbnails(this.prisma, this.queue, this.env.cacheDir, id);
    await this.audit.record({ action: 'tmdb.unlinked', userId: user.id, ip, targetType: 'MediaItem', targetId: id });
  }

  /** Miniatura de um resultado de busca: arquivo do TMDB, nunca uma URL informada pelo cliente. */
  async preview(file: string, user: SessionUser): Promise<string> {
    if (!IMAGE_PATH.test(`/${file}`)) throw notFound('Imagem não encontrada.');
    const client = await this.tmdb.client();
    if (!this.previews.hit(user.id)) throw tooMany();
    return cachePreview(this.env.cacheDir, client, file);
  }
}
