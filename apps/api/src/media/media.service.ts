import { Injectable } from '@nestjs/common';
import { artworkUrlOfType, availabilityOf, TMDB, TVMAZE } from '@nexora/catalog';
import type { Prisma } from '@nexora/database';
import {
  normalizeSearchText,
  slugify,
  TVMAZE_ATTRIBUTION,
  type CastMember,
  type CommunityRating,
  type MetadataAttribution,
  type SessionUser,
} from '@nexora/shared';
import { can, visibleItems } from '../core/access';
import { AuditService } from '../core/audit.service';
import { conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { MetadataService } from '../metadata/service';
import { itemState, readPayload, tvmazeState, type MetadataRow } from '../tmdb/state';
import { TmdbService } from '../tmdb/tmdb.service';
import { TvmazeService } from '../tvmaze/tvmaze.service';
import type { UpdateEpisodeDto, UpdateMediaDto } from './media.dto';
import { playableVersion, toProgress, toVersionDto, versionInclude } from './playable.service';

const detailInclude = (userId: string) =>
  ({
    library: { select: { name: true } },
    movie: true,
    artwork: { orderBy: { isPrimary: 'desc' } },
    genres: { include: { genre: true } },
    favorites: { where: { userId } },
    watchlist: { where: { userId } },
    versions: { include: versionInclude, orderBy: { createdAt: 'asc' } },
    externalMetadata: true,
    credits: {
      where: { role: { in: ['ACTOR', 'DIRECTOR', 'WRITER'] } },
      include: { person: { include: { artwork: true } } },
      orderBy: { position: 'asc' },
    },
    series: {
      include: {
        seasons: {
          orderBy: { number: 'asc' },
          include: {
            artwork: true,
            episodes: {
              orderBy: { number: 'asc' },
              include: { artwork: true, versions: { include: versionInclude, orderBy: { createdAt: 'asc' } } },
            },
          },
        },
      },
    },
  }) satisfies Prisma.MediaItemInclude;

const day = (value: Date | null | undefined) => value?.toISOString().slice(0, 10) ?? null;

/** Nota e crédito vêm de quem gravou os dados que a obra exibe. */
function provenance(tmdb: MetadataRow | undefined, tvmaze: MetadataRow | undefined) {
  const fromTmdb = readPayload(tmdb).rating;
  const show = readPayload(tvmaze);
  const rating: CommunityRating | null = fromTmdb
    ? { ...fromTmdb, source: TMDB }
    : show.rating && { ...show.rating, source: TVMAZE };
  // A URL só existe enquanto há dados do TVmaze gravados.
  const attribution: MetadataAttribution | null = show.url ? { ...TVMAZE_ATTRIBUTION, url: show.url } : null;
  return { rating, attribution };
}

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tmdb: TmdbService,
    private readonly tvmaze: TvmazeService,
    private readonly metadata?: MetadataService,
  ) {}

  async assertVisible(id: string, user: SessionUser): Promise<void> {
    const found = await this.prisma.mediaItem.count({ where: { id, ...visibleItems(user) } });
    if (!found) throw notFound('Mídia não encontrada.');
  }

  async detail(id: string, user: SessionUser) {
    const item = await this.prisma.mediaItem.findFirst({
      where: { id, ...visibleItems(user) },
      include: detailInclude(user.id),
    });
    if (!item) throw notFound('Mídia não encontrada.');
    const episodes = item.series?.seasons.flatMap((s) => s.episodes) ?? [];
    const progress = await this.prisma.playbackProgress.findMany({
      where: { userId: user.id, playableId: { in: [item.id, ...episodes.map((e) => e.id)] } },
    });
    const progressOf = (playableId: string) => toProgress(progress.find((p) => p.playableId === playableId));
    const preferred = playableVersion(item.versions);
    const editor = can(user, 'media.edit_metadata');
    const readiness = editor ? { ready: await this.tmdb.ready() } : {};
    const tmdbRow = item.externalMetadata.find((row) => row.provider === TMDB);
    const tvmazeRow = item.externalMetadata.find((row) => row.provider === TVMAZE);
    const tvmaze =
      item.type === 'SERIES'
        ? { ...tvmazeState(tvmazeRow), ...(editor ? { ready: await this.tvmaze.ready() } : {}) }
        : null;

    return {
      id: item.id,
      type: item.type,
      title: item.title,
      originalTitle: item.originalTitle,
      overview: item.overview,
      year: item.year,
      releaseDate: day(item.movie?.releaseDate),
      contentRating: item.contentRating,
      runtimeMinutes: item.runtimeMinutes,
      tagline: item.movie?.tagline ?? null,
      availability: item.availability,
      libraryId: item.libraryId,
      libraryName: item.library.name,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
      posterUrl: artworkUrlOfType(item.artwork, 'POSTER'),
      backdropUrl: artworkUrlOfType(item.artwork, 'BACKDROP'),
      genres: item.genres.map((g) => g.genre.name).sort(),
      lockedFields: item.lockedFields,
      tmdb: { ...itemState(tmdbRow), ...readiness },
      tvmaze,
      engine: (await this.metadata?.engine.getState(item.id)) ?? undefined,
      ...provenance(tmdbRow, tvmazeRow),
      cast: item.credits.map((credit) => ({
        id: credit.personId,
        name: credit.person.name,
        character: credit.characterName,
        role: credit.role as CastMember['role'],
        profileUrl: artworkUrlOfType(credit.person.artwork, 'PROFILE'),
      })),
      progress: item.type === 'SERIES' ? null : progressOf(item.id),
      isFavorite: item.favorites.length > 0,
      isInWatchlist: item.watchlist.length > 0,
      series: item.series && {
        seasons: item.series.seasons.map((season) => ({
          id: season.id,
          number: season.number,
          title: season.title,
          overview: season.overview,
          posterUrl: artworkUrlOfType(season.artwork, 'POSTER'),
          episodeCount: season.episodes.length,
          episodes: season.episodes.map((episode) => ({
            id: episode.id,
            seasonNumber: season.number,
            number: episode.number,
            absoluteNumber: episode.absoluteNumber,
            title: episode.title,
            overview: episode.overview,
            airDate: day(episode.airDate),
            runtimeMinutes: episode.runtimeMinutes,
            stillUrl: artworkUrlOfType(episode.artwork, 'THUMBNAIL'),
            availability: availabilityOf(episode.versions.flatMap((v) => v.files)),
            playableFileId:
              playableVersion(episode.versions)?.files.find((f) => f.availability === 'AVAILABLE')?.id ?? null,
            progress: progressOf(episode.id),
          })),
        })),
      },
      versions: item.versions.map(toVersionDto),
      playableFileId: preferred?.files.find((f) => f.availability === 'AVAILABLE')?.id ?? null,
    };
  }

  async update(id: string, input: UpdateMediaDto, user: SessionUser, ip?: string) {
    await this.assertVisible(id, user);
    const { genres, lockedFields, ...fields } = input;
    const current = await this.prisma.mediaItem.findUniqueOrThrow({ where: { id } });
    const edited = [
      ...Object.entries(fields).filter(([, v]) => v !== undefined).map(([k]) => k),
      ...(genres ? ['genres'] : []),
    ];
    const title = fields.title ?? current.title;
    const originalTitle = fields.originalTitle === undefined ? current.originalTitle : fields.originalTitle;

    await this.prisma.$transaction(async (tx) => {
      await tx.mediaItem.update({
        where: { id },
        data: {
          ...fields,
          sortTitle: normalizeSearchText(title),
          searchText: normalizeSearchText(`${title} ${originalTitle ?? ''}`),
          // Campos editados à mão ficam protegidos da identificação automática.
          lockedFields: lockedFields ?? [...new Set([...current.lockedFields, ...edited])],
        },
      });
      if (!genres) return;
      const names = new Map(genres.map((name) => [slugify(name), name.trim()]));
      names.delete('');
      await tx.genre.createMany({
        data: [...names].map(([slug, name]) => ({ slug, name })),
        skipDuplicates: true,
      });
      const rows = await tx.genre.findMany({ where: { slug: { in: [...names.keys()] } } });
      await tx.mediaItemGenre.deleteMany({ where: { mediaItemId: id } });
      await tx.mediaItemGenre.createMany({ data: rows.map((g) => ({ mediaItemId: id, genreId: g.id })) });
    });
    await this.audit.record({
      action: 'media.updated',
      userId: user.id,
      ip,
      targetType: 'MediaItem',
      targetId: id,
      details: { fields: edited },
    });
    return this.detail(id, user);
  }

  async episode(id: string, user: SessionUser) {
    const episode = await this.prisma.episode.findFirst({
      where: { id, season: { series: { mediaItem: visibleItems(user) } } },
      include: {
        artwork: true,
        season: { include: { series: { include: { mediaItem: true } } } },
        versions: { include: versionInclude, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!episode) throw notFound('Episódio não encontrado.');
    const progress = await this.prisma.playbackProgress.findUnique({
      where: {
        userId_playableType_playableId: { userId: user.id, playableType: 'EPISODE', playableId: id },
      },
    });
    const series = episode.season.series.mediaItem;
    return {
      id: episode.id,
      seasonNumber: episode.season.number,
      number: episode.number,
      absoluteNumber: episode.absoluteNumber,
      title: episode.title,
      overview: episode.overview,
      airDate: day(episode.airDate),
      runtimeMinutes: episode.runtimeMinutes,
      stillUrl: artworkUrlOfType(episode.artwork, 'THUMBNAIL'),
      availability: availabilityOf(episode.versions.flatMap((v) => v.files)),
      progress: toProgress(progress),
      series: { id: series.id, title: series.title, libraryId: series.libraryId },
      season: { id: episode.season.id, number: episode.season.number, title: episode.season.title },
      versions: episode.versions.map(toVersionDto),
      playableFileId:
        playableVersion(episode.versions)?.files.find((f) => f.availability === 'AVAILABLE')?.id ?? null,
    };
  }

  async updateEpisode(id: string, input: UpdateEpisodeDto, user: SessionUser, ip?: string) {
    const before = await this.episode(id, user);
    const { seasonNumber, episodeNumber, airDate, ...fields } = input;

    await this.prisma.$transaction(async (tx) => {
      const season = await tx.season.upsert({
        where: {
          seriesId_number: { seriesId: before.series.id, number: seasonNumber ?? before.seasonNumber },
        },
        create: { seriesId: before.series.id, number: seasonNumber ?? before.seasonNumber },
        update: {},
      });
      const number = episodeNumber ?? before.number;
      const clash = await tx.episode.findUnique({
        where: { seasonId_number: { seasonId: season.id, number } },
      });
      if (clash && clash.id !== id) {
        throw conflict('EPISODE_CONFLICT', 'Já existe um episódio com essa temporada e número.');
      }
      await tx.episode.update({
        where: { id },
        data: {
          ...fields,
          seasonId: season.id,
          number,
          airDate: airDate === undefined ? undefined : airDate && new Date(airDate),
        },
      });
      // Temporada que ficou vazia após a correção some.
      await tx.season.deleteMany({ where: { id: before.season.id, episodes: { none: {} } } });
    });
    await this.audit.record({
      action: 'episode.updated',
      userId: user.id,
      ip,
      targetType: 'Episode',
      targetId: id,
    });
    return this.episode(id, user);
  }

  async setFlag(flag: 'favorite' | 'watchlist', id: string, user: SessionUser, on: boolean): Promise<void> {
    await this.assertVisible(id, user);
    const data = { userId: user.id, mediaItemId: id };
    const table = flag === 'favorite' ? this.prisma.favorite : this.prisma.watchlist;
    // Os dois modelos têm a mesma forma; o cast evita a união de assinaturas incompatíveis.
    const delegate = table as PrismaService['favorite'];
    if (on) await delegate.createMany({ data: [data], skipDuplicates: true });
    else await delegate.deleteMany({ where: data });
  }
}
