import { Injectable } from '@nestjs/common';
import type { PlayableType, Prisma } from '@nexora/database';
import { percentageOf, videoMimeType, type ProgressState } from '@nexora/media';
import type { NextEpisodeSummary, SessionUser } from '@nexora/shared';
import { visibleItems } from '../core/access';
import { AppError, badRequest, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';

export const versionInclude = {
  files: true,
  audioTracks: { orderBy: { streamIndex: 'asc' } },
  subtitleTracks: { orderBy: [{ streamIndex: 'asc' }, { externalPath: 'asc' }] },
  chapters: { orderBy: { position: 'asc' } },
} satisfies Prisma.MediaVersionInclude;

export type VersionRow = Prisma.MediaVersionGetPayload<{ include: typeof versionInclude }>;

const CONVERTIBLE = new Set(['srt', 'subrip', 'vtt', 'webvtt']);

export const isConvertible = (track: { externalPath: string | null; format: string }) =>
  track.externalPath !== null && CONVERTIBLE.has(track.format.toLowerCase());

export function toProgress(
  row: { positionSeconds: number; durationSeconds: number; completed: boolean } | null | undefined,
): ProgressState | null {
  if (!row) return null;
  return {
    positionSeconds: row.positionSeconds,
    durationSeconds: row.durationSeconds,
    percentage: percentageOf(row.positionSeconds, row.durationSeconds, row.completed),
    completed: row.completed,
  };
}

const bestFile = (version: VersionRow) =>
  version.files.find((f) => f.availability === 'AVAILABLE') ?? version.files[0];

/** Versão preferida disponível; senão a primeira disponível. */
export function playableVersion(versions: VersionRow[]) {
  const available = versions.filter((v) => bestFile(v)?.availability === 'AVAILABLE');
  return available.find((v) => v.isPreferred) ?? available[0] ?? null;
}

export function toVersionDto(version: VersionRow) {
  const file = bestFile(version);
  return {
    id: version.id,
    label: version.label,
    isPreferred: version.isPreferred,
    width: version.width,
    height: version.height,
    durationSeconds: version.durationSeconds,
    file: file
      ? {
          id: file.id,
          container: file.container,
          videoCodec: file.videoCodec,
          hdrFormat: file.hdrFormat,
          bitrate: file.bitrate === null ? null : Number(file.bitrate),
          sizeBytes: Number(file.bytes),
          durationSeconds: version.durationSeconds,
          availability: file.availability,
          audioTracks: version.audioTracks.map((t) => ({
            id: t.id,
            index: t.streamIndex,
            codec: t.codec,
            language: t.language,
            title: t.title,
            channels: t.channels,
            isDefault: t.isDefault,
          })),
          subtitleTracks: version.subtitleTracks.map((t) => ({
            id: t.id,
            index: t.streamIndex,
            format: t.format,
            language: t.language,
            title: t.title,
            isDefault: t.isDefault,
            isForced: t.isForced,
            convertible: isConvertible(t),
          })),
        }
      : null,
  };
}

export interface Playable {
  playableType: PlayableType;
  playableId: string;
  title: string;
  subtitle: string | null;
  versions: VersionRow[];
  /** Posição na série; só em episódios. */
  episode?: { seriesId: string; seasonNumber: number; number: number };
}

const pad = (value: number) => String(value).padStart(2, '0');

@Injectable()
export class PlayableService {
  constructor(private readonly prisma: PrismaService) {}

  /** Carrega um filme/vídeo ou episódio acessível; inacessível responde 404. */
  async load(playableType: PlayableType, playableId: string, user: SessionUser): Promise<Playable> {
    if (playableType === 'MEDIA_ITEM') {
      const item = await this.prisma.mediaItem.findFirst({
        where: { id: playableId, ...visibleItems(user) },
        include: { versions: { include: versionInclude, orderBy: { createdAt: 'asc' } } },
      });
      if (!item) throw notFound('Mídia não encontrada.');
      if (item.type === 'SERIES') {
        throw badRequest('SERIES_NOT_PLAYABLE', 'Escolha um episódio para reproduzir.');
      }
      return {
        playableType,
        playableId,
        title: item.title,
        subtitle: item.year ? String(item.year) : null,
        versions: item.versions,
      };
    }
    const episode = await this.prisma.episode.findFirst({
      where: { id: playableId, season: { series: { mediaItem: visibleItems(user) } } },
      include: {
        season: { include: { series: { include: { mediaItem: true } } } },
        versions: { include: versionInclude, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!episode) throw notFound('Episódio não encontrado.');
    const code = `S${pad(episode.season.number)}E${pad(episode.number)}`;
    return {
      playableType,
      playableId,
      title: episode.season.series.mediaItem.title,
      subtitle: episode.title ? `${code} · ${episode.title}` : code,
      versions: episode.versions,
      episode: {
        seriesId: episode.season.seriesId,
        seasonNumber: episode.season.number,
        number: episode.number,
      },
    };
  }

  /**
   * Primeiro episódio disponível depois do atual, por temporada e número.
   * Especiais (temporada 0) só continuam em especiais.
   */
  private async nextEpisode(
    { seriesId, seasonNumber, number }: NonNullable<Playable['episode']>,
    userId: string,
  ): Promise<NextEpisodeSummary | null> {
    const next = await this.prisma.episode.findFirst({
      where: {
        season: { seriesId, number: seasonNumber === 0 ? 0 : { not: 0 } },
        OR: [
          { season: { number: seasonNumber }, number: { gt: number } },
          { season: { number: { gt: seasonNumber } } },
        ],
        versions: { some: { files: { some: { availability: 'AVAILABLE' } } } },
      },
      orderBy: [{ season: { number: 'asc' } }, { number: 'asc' }],
      include: { season: true, versions: { include: versionInclude, orderBy: { createdAt: 'asc' } } },
    });
    if (!next) return null;
    const progress = await this.prisma.playbackProgress.findUnique({
      where: { userId_playableType_playableId: { userId, playableType: 'EPISODE', playableId: next.id } },
    });
    return {
      id: next.id,
      title: next.title,
      seasonNumber: next.season.number,
      number: next.number,
      durationSeconds: playableVersion(next.versions)?.durationSeconds ?? null,
      runtimeMinutes: next.runtimeMinutes,
      progress: toProgress(progress),
    };
  }

  async playback(playableType: PlayableType, playableId: string, user: SessionUser, fileId?: string) {
    const playable = await this.load(playableType, playableId, user);
    let version: VersionRow | null;
    let file: VersionRow['files'][number] | undefined;
    if (fileId) {
      version = playable.versions.find((v) => v.files.some((f) => f.id === fileId)) ?? null;
      file = version?.files.find((f) => f.id === fileId);
      if (!version) throw notFound('Arquivo não pertence a esta mídia.');
    } else {
      version = playableVersion(playable.versions);
      file = version ? bestFile(version) : undefined;
    }
    if (!version || !file || file.availability !== 'AVAILABLE') {
      throw new AppError(409, 'MEDIA_UNAVAILABLE', 'A mídia está indisponível no momento.');
    }
    const progress = await this.prisma.playbackProgress.findUnique({
      where: { userId_playableType_playableId: { userId: user.id, playableType, playableId } },
    });
    const state = toProgress(progress);
    const streamUrl = `/api/stream/files/${file.id}`;
    return {
      method: 'DIRECT_PLAY' as const,
      fileId: file.id,
      streamUrl,
      container: file.container,
      mimeType: videoMimeType(file.relativePath),
      durationSeconds: version.durationSeconds,
      title: playable.title,
      subtitle: playable.subtitle,
      audioTracks: toVersionDto(version).file!.audioTracks,
      subtitleTracks: version.subtitleTracks.map((t) => ({
        id: t.id,
        format: t.format,
        language: t.language,
        title: t.title,
        isDefault: t.isDefault,
        isForced: t.isForced,
        url: isConvertible(t) ? `${streamUrl}/subtitles/${t.id}.vtt` : null,
      })),
      chapters: version.chapters.map((c) => ({
        title: c.title,
        startSeconds: c.startSeconds,
        endSeconds: c.endSeconds,
      })),
      resume: state && {
        positionSeconds: state.positionSeconds,
        percentage: state.percentage,
        completed: state.completed,
      },
      nextEpisode: playable.episode ? await this.nextEpisode(playable.episode, user.id) : null,
    };
  }
}
