import { Injectable } from '@nestjs/common';
import type { Prisma } from '@nexora/database';
import type { MediaCard, SessionUser } from '@nexora/shared';
import { visibleItems } from '../core/access';
import { PrismaService } from '../core/prisma.service';
import { CardsService, playableKey, type PlayableRef } from './cards.service';

export interface HomeSection {
  id: string;
  title: string;
  layout: 'POSTER' | 'BACKDROP' | 'CONTINUE';
  items: MediaCard[];
}

const SIZE = 20;

@Injectable()
export class HomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cards: CardsService,
  ) {}

  private async continueWatching(user: SessionUser): Promise<MediaCard[]> {
    const progress = await this.prisma.playbackProgress.findMany({
      where: { userId: user.id, completed: false, positionSeconds: { gt: 0 } },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    const started = progress.filter((p) => p.positionSeconds / p.durationSeconds >= 0.01);
    const cards = await this.cards.playables(started, user);
    const series = new Set<string>();
    return started
      .flatMap((ref) => {
        const card = cards.get(playableKey(ref));
        if (!card || card.availability !== 'AVAILABLE') return [];
        // Um episódio por série: o mais recente.
        const group = card.mediaItemId ?? card.id;
        if (series.has(group)) return [];
        series.add(group);
        return [card];
      })
      .slice(0, SIZE);
  }

  /** Obras que o usuário já começou (progresso ou histórico). */
  private async startedWhere(user: SessionUser): Promise<Prisma.MediaItemWhereInput | null> {
    const select = { playableType: true, playableId: true } as const;
    const where = { userId: user.id };
    const refs: PlayableRef[] = [
      ...(await this.prisma.playbackProgress.findMany({ where, select })),
      ...(await this.prisma.playbackHistory.findMany({ where, select, distinct: ['playableType', 'playableId'] })),
    ];
    if (!refs.length) return null;
    const ids = (type: string) => refs.filter((r) => r.playableType === type).map((r) => r.playableId);
    return {
      OR: [
        { id: { in: ids('MEDIA_ITEM') } },
        { series: { seasons: { some: { episodes: { some: { id: { in: ids('EPISODE') } } } } } } },
      ],
    };
  }

  private async mostWatched(user: SessionUser): Promise<MediaCard[]> {
    // Contagem agregada do servidor inteiro, restrita ao que este usuário pode ver.
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT COALESCE(s."seriesId", h."playableId") AS "id"
      FROM "PlaybackHistory" h
      LEFT JOIN "Episode" e ON h."playableType" = 'EPISODE' AND e."id" = h."playableId"
      LEFT JOIN "Season" s ON s."id" = e."seasonId"
      GROUP BY 1 ORDER BY COUNT(*) DESC, 1 LIMIT 100`;
    return (await this.cards.byIds(rows.map((r) => r.id), user)).slice(0, SIZE);
  }

  private async recommendations(user: SessionUser, started: Prisma.MediaItemWhereInput | null) {
    const signals: Prisma.MediaItemWhereInput[] = [
      { favorites: { some: { userId: user.id } } },
      ...(started ? [started] : []),
    ];
    const genres = await this.prisma.mediaItemGenre.findMany({
      where: { mediaItem: { AND: [visibleItems(user), { OR: signals }] } },
      select: { genreId: true },
      distinct: ['genreId'],
    });
    if (!genres.length) return [];
    return this.cards.find(
      {
        genres: { some: { genreId: { in: genres.map((g) => g.genreId) } } },
        NOT: { OR: signals },
        availability: 'AVAILABLE',
      },
      { createdAt: 'desc' },
      user,
    );
  }

  async home(user: SessionUser): Promise<{ sections: HomeSection[] }> {
    const recent: Prisma.MediaItemOrderByWithRelationInput = { createdAt: 'desc' };
    const started = await this.startedWhere(user);
    const [continuing, added, movies, series, favorites, watchlist, popular, unwatched, recommended] =
      await Promise.all([
        this.continueWatching(user),
        this.cards.find({}, recent, user),
        this.cards.find({ type: 'MOVIE' }, recent, user),
        this.cards.find({ type: 'SERIES' }, recent, user),
        this.cards.find({ favorites: { some: { userId: user.id } } }, { sortTitle: 'asc' }, user),
        this.cards.find({ watchlist: { some: { userId: user.id } } }, { sortTitle: 'asc' }, user),
        this.mostWatched(user),
        this.cards.find({ availability: 'AVAILABLE', ...(started ? { NOT: started } : {}) }, recent, user),
        this.recommendations(user, started),
      ]);
    const section = (id: string, title: string, items: MediaCard[], layout: HomeSection['layout'] = 'POSTER') => ({
      id,
      title,
      layout,
      items,
    });
    return {
      sections: [
        section('continueWatching', 'Continuar assistindo', continuing, 'CONTINUE'),
        section('recentlyAdded', 'Adicionados recentemente', added),
        section('movies', 'Filmes', movies),
        section('series', 'Séries', series),
        section('favorites', 'Favoritos', favorites),
        section('watchlist', 'Minha lista', watchlist),
        section('mostWatched', 'Mais assistidos', popular),
        section('unwatched', 'Ainda não assistidos', unwatched),
        section('localRecommendations', 'Recomendados para você', recommended),
      ].filter((entry) => entry.items.length > 0),
    };
  }
}
