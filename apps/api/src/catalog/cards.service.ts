import { Injectable } from '@nestjs/common';
import type { PlayableType, Prisma } from '@nexora/database';
import { percentageOf } from '@nexora/media';
import { normalizeSearchText, slugify, type MediaCard, type Page, type SessionUser } from '@nexora/shared';
import { visibleItems } from '../core/access';
import { PrismaService } from '../core/prisma.service';
import { mediaCardInclude, toMediaCard, type MediaCardRow } from '../libraries/mappers';
import type { ItemsQueryDto } from '../libraries/library.dto';

export interface PlayableRef {
  playableType: PlayableType;
  playableId: string;
}

export const playableKey = (ref: PlayableRef) => `${ref.playableType}:${ref.playableId}`;

const pad = (value: number) => String(value).padStart(2, '0');

@Injectable()
export class CardsService {
  constructor(private readonly prisma: PrismaService) {}

  async cards(rows: MediaCardRow[], user: SessionUser): Promise<MediaCard[]> {
    const progress = await this.prisma.playbackProgress.findMany({
      where: { userId: user.id, playableType: 'MEDIA_ITEM', playableId: { in: rows.map((r) => r.id) } },
    });
    const byId = new Map(progress.map((entry) => [entry.playableId, entry]));
    return rows.map((row) => toMediaCard(row, byId.get(row.id)));
  }

  async find(
    where: Prisma.MediaItemWhereInput,
    orderBy: Prisma.MediaItemOrderByWithRelationInput,
    user: SessionUser,
    take = 20,
    skip = 0,
  ): Promise<MediaCard[]> {
    const rows = await this.prisma.mediaItem.findMany({
      where: { AND: [visibleItems(user), where] },
      include: mediaCardInclude(user.id),
      orderBy: [orderBy, { id: 'asc' }],
      skip,
      take,
    });
    return this.cards(rows, user);
  }

  /** Cards na ordem dos ids informados (somente os acessíveis). */
  async byIds(ids: string[], user: SessionUser): Promise<MediaCard[]> {
    const cards = await this.find({ id: { in: ids } }, { sortTitle: 'asc' }, user, ids.length);
    const byId = new Map(cards.map((card) => [card.id, card]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  /** Cards de filmes e episódios, indexados por playable; inacessíveis ficam de fora. */
  async playables(refs: PlayableRef[], user: SessionUser): Promise<Map<string, MediaCard>> {
    const ids = (type: PlayableType) => refs.filter((r) => r.playableType === type).map((r) => r.playableId);
    const episodes = await this.prisma.episode.findMany({
      where: { id: { in: ids('EPISODE') }, season: { series: { mediaItem: visibleItems(user) } } },
      include: { season: true, versions: { include: { files: { select: { availability: true } } } } },
    });
    const items = await this.byIds([...ids('MEDIA_ITEM'), ...episodes.map((e) => e.season.seriesId)], user);
    const byId = new Map(items.map((card) => [card.id, card]));
    const result = new Map<string, MediaCard>();
    for (const id of ids('MEDIA_ITEM')) {
      const card = byId.get(id);
      if (card) result.set(playableKey({ playableType: 'MEDIA_ITEM', playableId: id }), card);
    }

    const progress = await this.prisma.playbackProgress.findMany({
      where: { userId: user.id, playableType: 'EPISODE', playableId: { in: episodes.map((e) => e.id) } },
    });
    for (const episode of episodes) {
      const series = byId.get(episode.season.seriesId);
      if (!series) continue;
      const state = progress.find((p) => p.playableId === episode.id);
      const available = episode.versions.some((v) => v.files.some((f) => f.availability === 'AVAILABLE'));
      result.set(playableKey({ playableType: 'EPISODE', playableId: episode.id }), {
        ...series,
        id: episode.id,
        type: 'EPISODE',
        mediaItemId: series.id,
        episodeId: episode.id,
        seasonNumber: episode.season.number,
        episodeNumber: episode.number,
        title: `${series.title} · S${pad(episode.season.number)}E${pad(episode.number)}`,
        overview: episode.overview ?? series.overview,
        runtimeMinutes: episode.runtimeMinutes,
        availability: available ? 'AVAILABLE' : 'UNAVAILABLE',
        progressPercent: state
          ? percentageOf(state.positionSeconds, state.durationSeconds, state.completed)
          : null,
      });
    }
    return result;
  }

  /** "Assistido" = filme concluído, ou série com todos os episódios concluídos. */
  private async watchedWhere(user: SessionUser): Promise<Prisma.MediaItemWhereInput> {
    const completed = await this.prisma.playbackProgress.findMany({
      where: { userId: user.id, completed: true },
      select: { playableType: true, playableId: true },
    });
    const ids = (type: PlayableType) => completed.filter((c) => c.playableType === type).map((c) => c.playableId);
    return {
      OR: [
        { id: { in: ids('MEDIA_ITEM') } },
        {
          series: {
            seasons: {
              some: { episodes: { some: {} } },
              every: { episodes: { every: { id: { in: ids('EPISODE') } } } },
            },
          },
        },
      ],
    };
  }

  async search(
    query: ItemsQueryDto & { libraryId?: string },
    user: SessionUser,
  ): Promise<Page<MediaCard>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 40;
    const terms = normalizeSearchText(query.q ?? '').split(' ').filter(Boolean).slice(0, 12);
    const watched = query.watched === undefined ? null : await this.watchedWhere(user);
    const filters: Prisma.MediaItemWhereInput[] = [
      visibleItems(user),
      ...terms.map((term) => ({
        OR: [
          { searchText: { contains: term } },
          ...(slugify(term) ? [{ genres: { some: { genre: { slug: { contains: slugify(term) } } } } }] : []),
          { credits: { some: { person: { name: { contains: term, mode: 'insensitive' as const } } } } },
        ],
      })),
      ...(query.genre ? [{ genres: { some: { genre: { slug: slugify(query.genre) } } } }] : []),
      ...(watched ? [query.watched === 'true' ? watched : { NOT: watched }] : []),
    ];
    const where: Prisma.MediaItemWhereInput = {
      libraryId: query.libraryId,
      type: query.type,
      year: query.year,
      AND: filters,
    };
    const sort = query.sort === 'recent' ? '-createdAt' : (query.sort ?? 'title');
    const direction: Prisma.SortOrder = sort.startsWith('-') ? 'desc' : 'asc';
    const field = sort.replace('-', '');
    const orderBy: Prisma.MediaItemOrderByWithRelationInput =
      field === 'year'
        ? { year: { sort: direction, nulls: 'last' } }
        : field === 'createdAt'
          ? { createdAt: direction }
          : { sortTitle: direction };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.mediaItem.count({ where }),
      this.prisma.mediaItem.findMany({
        where,
        include: mediaCardInclude(user.id),
        orderBy: [orderBy, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      items: await this.cards(rows, user),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }
}
