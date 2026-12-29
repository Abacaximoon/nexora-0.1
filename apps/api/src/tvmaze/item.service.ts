/** Correção manual de uma série no TVmaze: buscar, vincular, atualizar e desvincular. */
import { Inject, Injectable } from '@nestjs/common';
import { TVMAZE } from '@nexora/catalog';
import type { SessionUser, TmdbJobRef, TvmazeSearchResult } from '@nexora/shared';
import path from 'node:path';
import { RateLimiter } from '../auth/rate-limit';
import { visibleItems } from '../core/access';
import { AuditService } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { badRequest, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import { detach } from '../tmdb/enrich';
import { storeImage } from '../tmdb/images';
import { assertOwnProvider, requestLink, restoreThumbnails } from '../tmdb/link';
import { linkOf } from '../tmdb/state';
import { isImagePath } from './client';
import { candidate } from './details';
import { imageName, PREVIEWS } from './source';
import { tooManyTvmaze, TvmazeService } from './tvmaze.service';

@Injectable()
export class TvmazeItemService {
  private readonly searches = new RateLimiter(30, 60_000);
  private readonly previews = new RateLimiter(300, 60_000);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
    private readonly tvmaze: TvmazeService,
  ) {}

  /** Filmes nunca chegam ao TVmaze. */
  private async series(id: string, user: SessionUser) {
    const item = await this.prisma.mediaItem.findFirst({
      where: { id, ...visibleItems(user) },
      include: { externalMetadata: true },
    });
    if (!item) throw notFound('Mídia não encontrada.');
    if (item.type !== 'SERIES') throw badRequest('TVMAZE_SERIES_ONLY', 'O TVmaze atende apenas séries.');
    return item;
  }

  async search(
    id: string,
    user: SessionUser,
    input: { query?: string; year?: number; ignoreYear?: 'true' | 'false' },
  ): Promise<{ results: TvmazeSearchResult[] }> {
    const item = await this.series(id, user);
    const client = await this.tvmaze.client();
    if (!this.searches.hit(user.id)) throw tooManyTvmaze();
    const query = input.query?.trim() || item.title;
    // O ano da obra só restringe a busca padrão; a API não filtra por ano, então é feito aqui.
    const year = input.ignoreYear === 'true' ? null : (input.year ?? (input.query ? null : item.year));
    const found = (await client.search(query)).flatMap((entry) => (entry.show ? [candidate(entry.show)] : []));
    return {
      results: found
        .filter((show) => year === null || show.year === year)
        .map((show) => ({
          tvmazeId: show.id,
          title: show.title,
          year: show.year,
          overview: show.overview,
          posterUrl: show.posterPath ? `/api/metadata/tvmaze-preview/${show.posterPath}` : null,
          network: show.network,
          language: show.language,
          url: show.url,
        })),
    };
  }

  async link(id: string, tvmazeId: number, user: SessionUser, ip?: string): Promise<TmdbJobRef> {
    const item = await this.series(id, user);
    await this.tvmaze.client();
    assertOwnProvider(item.externalMetadata, TVMAZE);
    const value = `tv:${tvmazeId}`;
    const job = await requestLink(this.prisma, this.queue, id, value, TVMAZE);
    await this.audit.record({
      action: 'tvmaze.linked',
      userId: user.id,
      ip,
      targetType: 'MediaItem',
      targetId: id,
      details: { link: value },
    });
    return job;
  }

  async refresh(id: string, user: SessionUser, ip?: string): Promise<TmdbJobRef> {
    const item = await this.series(id, user);
    await this.tvmaze.client();
    assertOwnProvider(item.externalMetadata, TVMAZE);
    const row = item.externalMetadata.find((entry) => entry.provider === TVMAZE);
    const requested = row && linkOf(row.externalId) ? row.externalId : null;
    const job = await requestLink(this.prisma, this.queue, id, requested, TVMAZE);
    await this.audit.record({
      action: 'tvmaze.refreshed',
      userId: user.id,
      ip,
      targetType: 'MediaItem',
      targetId: id,
    });
    return job;
  }

  async unlink(id: string, user: SessionUser, ip?: string): Promise<void> {
    await this.series(id, user);
    await detach(this.prisma, id, 'UNLINKED', TVMAZE);
    await restoreThumbnails(this.prisma, this.queue, this.env.cacheDir, id);
    await this.audit.record({ action: 'tvmaze.unlinked', userId: user.id, ip, targetType: 'MediaItem', targetId: id });
  }

  /** Miniatura de um resultado de busca: só caminhos de imagem do TVmaze, nunca uma URL do cliente. */
  async preview(source: string, user: SessionUser): Promise<string> {
    if (!isImagePath(source)) throw notFound('Imagem não encontrada.');
    const client = await this.tvmaze.client();
    if (!this.previews.hit(user.id)) throw tooManyTvmaze();
    const target = path.join(this.env.cacheDir, PREVIEWS, imageName(source));
    await storeImage(target, () => client.image(source));
    return target;
  }
}
