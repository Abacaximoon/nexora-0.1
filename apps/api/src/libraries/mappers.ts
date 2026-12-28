import type { Prisma } from '@nexora/database';
import { ADMINISTRATOR_ROLE, type LibraryDto, type MediaCard, type SessionUser } from '@nexora/shared';
import path from 'node:path';

export const libraryInclude = {
  folders: { include: { storageLocation: true }, orderBy: { createdAt: 'asc' } },
  access: { select: { roleId: true } },
  _count: { select: { items: true } },
} satisfies Prisma.LibraryInclude;

export type LibraryRow = Prisma.LibraryGetPayload<{ include: typeof libraryInclude }>;

export const isAdministrator = (user: SessionUser) => user.role.name === ADMINISTRATOR_ROLE;

export function toLibraryDto(library: LibraryRow, viewer: SessionUser): LibraryDto {
  // Caminhos do servidor e papéis só interessam a quem gerencia.
  const manages = viewer.permissions.some((p) => p === 'library.manage' || p === 'storage.manage');
  return {
    id: library.id,
    name: library.name,
    slug: library.slug,
    description: library.description,
    type: library.type,
    icon: library.icon,
    layout: library.layout,
    coverAspect: library.coverAspect,
    metadataLanguage: library.metadataLanguage,
    autoOrganize: library.autoOrganize,
    watchEnabled: library.watchEnabled,
    folderCount: library.folders.length,
    itemCount: library._count.items,
    folders: library.folders.map((folder) => ({
      id: folder.id,
      storageLocationId: folder.storageLocationId,
      storageLocationName: folder.storageLocation.name,
      path: manages ? path.join(folder.storageLocation.path, folder.relativePath) : '',
      status: folder.storageLocation.status,
    })),
    roleIds: manages ? library.access.map((entry) => entry.roleId) : [],
    createdAt: library.createdAt.toISOString(),
    updatedAt: library.updatedAt.toISOString(),
  };
}

export function mediaCardInclude(userId: string) {
  return {
    library: { select: { name: true } },
    genres: { include: { genre: true } },
    artwork: { where: { isPrimary: true, type: { in: ['POSTER', 'BACKDROP'] } } },
    favorites: { where: { userId }, select: { userId: true } },
    watchlist: { where: { userId }, select: { userId: true } },
  } satisfies Prisma.MediaItemInclude;
}

export type MediaCardRow = Prisma.MediaItemGetPayload<{ include: ReturnType<typeof mediaCardInclude> }>;

export function toMediaCard(
  item: MediaCardRow,
  progress?: { positionSeconds: number; durationSeconds: number; completed: boolean },
): MediaCard {
  // Somente arte remota: ainda não há rota para servir arquivos locais.
  const artwork = (type: 'POSTER' | 'BACKDROP') =>
    item.artwork.find((entry) => entry.type === type)?.remoteUrl ?? null;
  return {
    id: item.id,
    type: item.type,
    title: item.title,
    originalTitle: item.originalTitle,
    year: item.year,
    overview: item.overview,
    posterUrl: artwork('POSTER'),
    backdropUrl: artwork('BACKDROP'),
    contentRating: item.contentRating,
    runtimeMinutes: item.runtimeMinutes,
    genres: item.genres.map((entry) => entry.genre.name),
    libraryId: item.libraryId,
    libraryName: item.library.name,
    createdAt: item.createdAt.toISOString(),
    progressPercent: !progress
      ? null
      : progress.completed
        ? 100
        : progress.durationSeconds > 0
          ? Math.min(100, Math.max(0, Math.round((progress.positionSeconds / progress.durationSeconds) * 100)))
          : null,
    isFavorite: item.favorites.length > 0,
    isInWatchlist: item.watchlist.length > 0,
    availability: item.availability,
  };
}
