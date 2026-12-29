/**
 * Episódios que entraram como "filmes" soltos (nome não reconhecido na época). Só uma ação explícita
 * do usuário os junta à série; nenhum arquivo é movido.
 */
import { Body, Controller, Get, HttpCode, Inject, Injectable, Logger, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import {
  enqueueAutoMetadata,
  externalAliases,
  lockCatalog,
  PROVIDERS,
  readTmdbPreferences,
  recalculateAvailability,
  refreshPreferred,
} from '@nexora/catalog';
import type { Prisma } from '@nexora/database';
import { extractEpisodeTitle, identify } from '@nexora/media';
import type { LooseEpisode, SessionUser } from '@nexora/shared';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsUUID, Max, Min, ValidateNested } from 'class-validator';
import type { Request } from 'express';
import path from 'node:path';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { visibleItems } from '../core/access';
import { AuditService } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { badRequest, conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import type { AuthContext } from '../core/request';
import { restoreThumbnails } from '../tmdb/link';
import { matchKey } from '../tmdb/match';
import { holds, lockTmdb } from '../tmdb/state';

export interface SeriesNames {
  titles: string[];
  year: number | null;
  /** "temporada:episódio" já existentes. */
  episodes: Set<string>;
}

export interface LooseSource {
  id: string;
  title: string;
  files: { relativePath: string; originalFilename: string | null }[];
}

/** O item é um episódio desta série? Exige o mesmo nome (e ano, quando os dois o informam). */
export function looseEpisode(series: SeriesNames, item: LooseSource): LooseEpisode | null {
  const file = item.files[0];
  if (!file) return null;
  const names = new Set(series.titles.map(matchKey));
  // O nome original primeiro; o caminho ajuda quando as pastas dizem a série e a temporada.
  for (const source of [file.originalFilename, file.relativePath]) {
    if (!source) continue;
    const { identity } = identify(source, 'SERIES');
    if (identity?.kind !== 'episode' || !names.has(matchKey(identity.title))) continue;
    if (identity.year !== null && series.year !== null && identity.year !== series.year) continue;
    return {
      itemId: item.id,
      title: item.title,
      fileName: file.originalFilename ?? path.posix.basename(file.relativePath),
      season: identity.season,
      episode: identity.episode,
      absolute: identity.absoluteNumber !== null,
      exists: series.episodes.has(`${identity.season}:${identity.episode}`),
    };
  }
  return null;
}

/** Tipos que a importação cria para um vídeo avulso; gravações pessoais e cursos ficam de fora. */
const LOOSE_TYPES = ['MOVIE', 'SHOW', 'DOCUMENTARY', 'OTHER'] as const;

const unavailable = () =>
  conflict('LOOSE_EPISODE_UNAVAILABLE', 'Um dos itens mudou e não pode mais ser juntado. Atualize a lista.');

export class LooseEpisodeDto {
  @ApiProperty() @IsUUID()
  itemId: string;

  @ApiProperty() @IsInt() @Min(0) @Max(200)
  season: number;

  @ApiProperty() @IsInt() @Min(1) @Max(9999)
  episode: number;
}

export class GroupEpisodesDto {
  @ApiProperty({ type: [LooseEpisodeDto] })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => LooseEpisodeDto)
  items: LooseEpisodeDto[];
}

type Db = Prisma.TransactionClient;

@Injectable()
export class LooseEpisodesService {
  private readonly logger = new Logger(LooseEpisodesService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
  ) {}

  private async series(db: Db, id: string, user: SessionUser) {
    const item = await db.mediaItem.findFirst({
      where: { id, ...visibleItems(user) },
      include: {
        externalMetadata: true,
        series: { include: { seasons: { include: { episodes: { select: { number: true } } } } } },
      },
    });
    if (!item) throw notFound('Mídia não encontrada.');
    if (item.type !== 'SERIES' || !item.series) throw badRequest('SERIES_ONLY', 'Só séries reúnem episódios.');
    return item;
  }

  private async find(db: Db, series: Awaited<ReturnType<LooseEpisodesService['series']>>, user: SessionUser) {
    const names: SeriesNames = {
      titles: [series.title, series.originalTitle ?? '', ...externalAliases(series.externalMetadata).aliases].filter(
        Boolean,
      ),
      year: series.year,
      episodes: new Set(
        series.series!.seasons.flatMap((season) => season.episodes.map((e) => `${season.number}:${e.number}`)),
      ),
    };
    const items = await db.mediaItem.findMany({
      where: {
        ...visibleItems(user),
        libraryId: series.libraryId,
        type: { in: [...LOOSE_TYPES] },
        // Vínculo ou edição manual: o usuário já disse o que é.
        lockedFields: { isEmpty: true },
        externalMetadata: { none: { provider: { in: PROVIDERS }, payload: { path: ['status'], equals: 'MATCHED' } } },
      },
      select: {
        id: true,
        title: true,
        runtimeMinutes: true,
        externalMetadata: { select: { payload: true } },
        versions: {
          orderBy: { createdAt: 'asc' },
          select: { files: { select: { relativePath: true, originalFilename: true } } },
        },
      },
    });
    return items.flatMap((item) => {
      if (item.externalMetadata.some(holds)) return [];
      const found = looseEpisode(names, { ...item, files: item.versions.flatMap((version) => version.files) });
      return found ? [{ ...found, runtimeMinutes: item.runtimeMinutes }] : [];
    });
  }

  async candidates(id: string, user: SessionUser): Promise<{ candidates: LooseEpisode[] }> {
    const series = await this.series(this.prisma, id, user);
    const found = await this.find(this.prisma, series, user);
    return {
      candidates: found
        .map(({ runtimeMinutes: _runtime, ...entry }) => entry)
        .sort((a, b) => a.season - b.season || a.episode - b.episode || a.fileName.localeCompare(b.fileName)),
    };
  }

  async group(id: string, input: GroupEpisodesDto, user: SessionUser, ip?: string): Promise<{ grouped: number }> {
    if (new Set(input.items.map((entry) => entry.itemId)).size !== input.items.length) {
      throw badRequest('LOOSE_EPISODE_REPEATED', 'Há itens repetidos na lista.');
    }
    const { libraryId } = await this.series(this.prisma, id, user);
    await this.prisma.$transaction(
      async (tx) => {
        // Mesma ordem de travas do processamento de informações: obra, depois catálogo.
        for (const itemId of [id, ...input.items.map((entry) => entry.itemId)].sort()) await lockTmdb(tx, itemId);
        await lockCatalog(tx, libraryId);
        const series = await this.series(tx, id, user);
        if (series.libraryId !== libraryId) throw unavailable();
        const found = new Map((await this.find(tx, series, user)).map((entry) => [entry.itemId, entry]));
        for (const wanted of input.items) {
          const candidate = found.get(wanted.itemId);
          if (!candidate) throw unavailable();
          await this.merge(tx, id, wanted, candidate);
        }
        await recalculateAvailability(tx, [id]);
      },
      { maxWait: 15_000, timeout: 120_000 },
    );
    await this.audit.record({
      action: 'media.episodes_grouped',
      userId: user.id,
      ip,
      targetType: 'MediaItem',
      targetId: id,
      details: { grouped: input.items.length },
    });
    await this.complete(id);
    return { grouped: input.items.length };
  }

  /** Passa versões, progresso, histórico, favoritos e listas do item solto para o episódio e a série. */
  private async merge(
    tx: Db,
    seriesId: string,
    wanted: LooseEpisodeDto,
    candidate: { fileName: string; absolute: boolean; episode: number; runtimeMinutes: number | null },
  ): Promise<void> {
    const season = await tx.season.upsert({
      where: { seriesId_number: { seriesId, number: wanted.season } },
      create: { seriesId, number: wanted.season },
      update: {},
    });
    const episode = await tx.episode.upsert({
      where: { seasonId_number: { seasonId: season.id, number: wanted.episode } },
      create: {
        seasonId: season.id,
        number: wanted.episode,
        absoluteNumber: candidate.absolute && candidate.episode === wanted.episode ? wanted.episode : null,
        title: extractEpisodeTitle(candidate.fileName),
        runtimeMinutes: candidate.runtimeMinutes,
      },
      update: {},
    });

    const item = { mediaItemId: wanted.itemId };
    await tx.mediaVersion.updateMany({ where: item, data: { mediaItemId: null, episodeId: episode.id } });
    await refreshPreferred(tx, { episodeId: episode.id });

    const from = { playableType: 'MEDIA_ITEM' as const, playableId: wanted.itemId };
    const to = { playableType: 'EPISODE' as const, playableId: episode.id };
    for (const progress of await tx.playbackProgress.findMany({ where: from })) {
      const key = { userId: progress.userId, ...to };
      const current = await tx.playbackProgress.findUnique({ where: { userId_playableType_playableId: key } });
      const values = {
        positionSeconds: progress.positionSeconds,
        durationSeconds: progress.durationSeconds,
        completed: progress.completed,
        updatedAt: progress.updatedAt,
      };
      if (!current) await tx.playbackProgress.create({ data: { ...key, ...values } });
      // Já havia progresso neste episódio: fica o mais recente.
      else if (current.updatedAt < progress.updatedAt) {
        await tx.playbackProgress.update({ where: { userId_playableType_playableId: key }, data: values });
      }
    }
    await tx.playbackProgress.deleteMany({ where: from });
    await tx.playbackHistory.updateMany({ where: from, data: to });

    const move = <T extends { mediaItemId: string }>(rows: T[]) =>
      rows.map((row) => ({ ...row, mediaItemId: seriesId }));
    const skipDuplicates = true;
    await tx.favorite.createMany({ data: move(await tx.favorite.findMany({ where: item })), skipDuplicates });
    await tx.watchlist.createMany({ data: move(await tx.watchlist.findMany({ where: item })), skipDuplicates });
    await tx.rating.createMany({ data: move(await tx.rating.findMany({ where: item })), skipDuplicates });
    await tx.collectionItem.createMany({
      data: move(await tx.collectionItem.findMany({ where: item })),
      skipDuplicates,
    });
    await tx.mediaItemTag.createMany({ data: move(await tx.mediaItemTag.findMany({ where: item })), skipDuplicates });
    await tx.mediaItemCategory.createMany({
      data: move(await tx.mediaItemCategory.findMany({ where: item })),
      skipDuplicates,
    });
    await tx.inboxFile.updateMany({ where: item, data: { mediaItemId: seriesId } });
    // Só o registro do item vazio: os arquivos agora pertencem ao episódio.
    await tx.mediaItem.delete({ where: { id: wanted.itemId } });
  }

  /** Miniaturas e informações dos episódios que acabaram de chegar. Uma falha não desfaz o agrupamento. */
  private async complete(seriesId: string): Promise<void> {
    await restoreThumbnails(this.prisma, this.queue, this.env.cacheDir, seriesId);
    try {
      const rows = await this.prisma.externalMetadata.findMany({ where: { mediaItemId: seriesId } });
      const held = rows.find(holds)?.provider;
      if (!held) await enqueueAutoMetadata(this.prisma, this.queue.metadata, seriesId);
      else if ((await readTmdbPreferences(this.prisma, held)).consent) {
        const payload = { itemId: seriesId, ...(held === 'tvmaze' ? { provider: held } : {}) };
        await this.queue.enqueue({ type: 'METADATA', targetId: seriesId, payload });
      }
    } catch (error) {
      this.logger.warn(`Informações não enfileiradas (${seriesId}): ${(error as Error).message}`);
    }
  }
}

@ApiTags('media')
@ApiCookieAuth()
@RequirePermissions('library.view', 'media.edit_metadata')
@Controller()
export class LooseEpisodesController {
  constructor(private readonly episodes: LooseEpisodesService) {}

  @Get('media/:id/loose-episodes')
  candidates(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.episodes.candidates(id, auth.user);
  }

  @Post('media/:id/loose-episodes')
  @HttpCode(200)
  group(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: GroupEpisodesDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.episodes.group(id, body, auth.user, request.ip);
  }
}
