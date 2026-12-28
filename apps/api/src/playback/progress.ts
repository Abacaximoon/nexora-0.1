import { Body, Controller, Get, Injectable, Put, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { PlayableType } from '@nexora/database';
import { computeProgress } from '@nexora/media';
import type { SessionUser } from '@nexora/shared';
import { IsBoolean, IsIn, IsNumber, IsString, IsUUID, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { CardsService, playableKey } from '../catalog/cards.service';
import { visibleItems } from '../core/access';
import { badRequest } from '../core/errors';
import { Optional, PageQueryDto } from '../core/pagination';
import { PrismaService } from '../core/prisma.service';
import { clientMeta, type AuthContext, type ClientMeta } from '../core/request';
import { mediaCardInclude } from '../libraries/mappers';
import { playableVersion, PlayableService, toProgress } from '../media/playable.service';

const TYPES = ['MEDIA_ITEM', 'EPISODE'] as const;
/** Inatividade a partir da qual um novo registro de histórico é aberto. */
const SESSION_GAP_MS = 30 * 60_000;

export class PlayableQueryDto {
  @ApiProperty({ enum: TYPES }) @IsIn(TYPES)
  playableType: PlayableType;

  @ApiProperty() @IsUUID()
  playableId: string;
}

export class SaveProgressDto extends PlayableQueryDto {
  @ApiProperty() @IsNumber({ allowNaN: false, allowInfinity: false })
  positionSeconds: number;

  @ApiProperty() @IsNumber({ allowNaN: false, allowInfinity: false })
  durationSeconds: number;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  completed?: boolean;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(120)
  deviceName?: string;
}

@Injectable()
export class ProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly playable: PlayableService,
    private readonly cards: CardsService,
  ) {}

  async save(input: SaveProgressDto, user: SessionUser, meta: ClientMeta) {
    const { playableType, playableId } = input;
    const playable = await this.playable.load(playableType, playableId, user);
    const state = computeProgress({
      positionSeconds: input.positionSeconds,
      durationSeconds: input.durationSeconds,
      completed: input.completed,
      serverDurationSeconds: playableVersion(playable.versions)?.durationSeconds,
    });
    if (!state) throw badRequest('INVALID_PROGRESS', 'Posição ou duração inválida.');

    const data = {
      positionSeconds: state.positionSeconds,
      durationSeconds: state.durationSeconds,
      completed: state.completed,
    };
    const key = { userId: user.id, playableType, playableId };
    await this.prisma.playbackProgress.upsert({
      where: { userId_playableType_playableId: key },
      create: { ...key, ...data },
      update: data,
    });

    const now = new Date();
    const open = await this.prisma.playbackHistory.findFirst({
      where: { ...key, endedAt: null, lastActivityAt: { gt: new Date(now.getTime() - SESSION_GAP_MS) } },
      orderBy: { lastActivityAt: 'desc' },
    });
    const activity = {
      lastActivityAt: now,
      endedAt: state.completed ? now : null,
      positionSeconds: state.positionSeconds,
      deviceName: input.deviceName,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    };
    if (open) await this.prisma.playbackHistory.update({ where: { id: open.id }, data: activity });
    else {
      // Salvar de novo logo após concluir não cria outra entrada.
      const justEnded = state.completed
        ? await this.prisma.playbackHistory.findFirst({
            where: { ...key, endedAt: { gt: new Date(now.getTime() - SESSION_GAP_MS) } },
          })
        : null;
      if (!justEnded) await this.prisma.playbackHistory.create({ data: { ...key, ...activity } });
    }
    return { progress: state };
  }

  async get(query: PlayableQueryDto, user: SessionUser) {
    await this.playable.load(query.playableType, query.playableId, user);
    const row = await this.prisma.playbackProgress.findUnique({
      where: {
        userId_playableType_playableId: {
          userId: user.id,
          playableType: query.playableType,
          playableId: query.playableId,
        },
      },
    });
    return { progress: toProgress(row) };
  }

  async history(query: PageQueryDto, user: SessionUser) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 30;
    const refs = await this.prisma.playbackHistory.findMany({
      where: { userId: user.id },
      select: { playableType: true, playableId: true },
      distinct: ['playableType', 'playableId'],
    });
    // Só conta o que o usuário ainda pode ver.
    const cards = await this.cards.playables(refs, user);
    const visible = refs.filter((ref) => cards.has(playableKey(ref)));
    const where = {
      userId: user.id,
      OR: TYPES.map((playableType) => ({
        playableType,
        playableId: { in: visible.filter((r) => r.playableType === playableType).map((r) => r.playableId) },
      })),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.playbackHistory.count({ where }),
      this.prisma.playbackHistory.findMany({
        where,
        orderBy: [{ lastActivityAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    const items = rows.map((row) => ({
      id: row.id,
      playedAt: row.lastActivityAt.toISOString(),
      positionSeconds: row.positionSeconds,
      playableType: row.playableType,
      playableId: row.playableId,
      media: cards.get(playableKey(row))!,
    }));
    return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
  }

  async flagged(flag: 'favorite' | 'watchlist', query: PageQueryDto, user: SessionUser) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 40;
    const where = { userId: user.id, mediaItem: visibleItems(user) };
    const args = {
      where,
      include: { mediaItem: { include: mediaCardInclude(user.id) } },
      orderBy: { createdAt: 'desc' as const },
      skip: (page - 1) * limit,
      take: limit,
    };
    const [total, rows] =
      flag === 'favorite'
        ? await Promise.all([this.prisma.favorite.count({ where }), this.prisma.favorite.findMany(args)])
        : await Promise.all([this.prisma.watchlist.count({ where }), this.prisma.watchlist.findMany(args)]);
    const items = await this.cards.cards(rows.map((r) => r.mediaItem), user);
    return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
  }
}

@ApiTags('playback')
@ApiCookieAuth()
@Controller()
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  @RequirePermissions('playback.watch')
  @Put('progress')
  save(@Body() body: SaveProgressDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.progress.save(body, auth.user, clientMeta(request));
  }

  @RequirePermissions('playback.watch')
  @Get('progress')
  get(@Query() query: PlayableQueryDto, @CurrentUser() auth: AuthContext) {
    return this.progress.get(query, auth.user);
  }

  @RequirePermissions('library.view')
  @Get('me/history')
  history(@Query() query: PageQueryDto, @CurrentUser() auth: AuthContext) {
    return this.progress.history(query, auth.user);
  }

  @RequirePermissions('library.view')
  @Get('me/favorites')
  favorites(@Query() query: PageQueryDto, @CurrentUser() auth: AuthContext) {
    return this.progress.flagged('favorite', query, auth.user);
  }

  @RequirePermissions('library.view')
  @Get('me/watchlist')
  watchlist(@Query() query: PageQueryDto, @CurrentUser() auth: AuthContext) {
    return this.progress.flagged('watchlist', query, auth.user);
  }
}
