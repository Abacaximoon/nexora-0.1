// Contrato de respostas da API. Os valores de enum espelham o schema Prisma.
export const LIBRARY_TYPES = [
  'MOVIE',
  'SERIES',
  'ANIME',
  'CARTOON',
  'DOCUMENTARY',
  'SHOW',
  'COURSE',
  'PERSONAL',
  'MIXED',
  'CUSTOM',
] as const;
export type LibraryType = (typeof LIBRARY_TYPES)[number];

export const LIBRARY_LAYOUTS = ['POSTER', 'BACKDROP', 'ADAPTIVE'] as const;
export type LibraryLayout = (typeof LIBRARY_LAYOUTS)[number];

export const MEDIA_TYPES = [
  'MOVIE',
  'SERIES',
  'DOCUMENTARY',
  'SHOW',
  'COURSE',
  'PERSONAL',
  'OTHER',
] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

export type StorageStatus = 'READY' | 'READ_ONLY' | 'MISSING' | 'UNAVAILABLE';
export type Availability = 'AVAILABLE' | 'UNAVAILABLE';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface UserPreferences {
  language: string;
  theme: string;
  accentColor: string;
  reduceMotion: boolean;
  coverSize: string;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: { id: string; name: string };
  permissions: string[];
  avatarUrl: string | null;
  preferences: UserPreferences;
}

export interface LibraryFolderDto {
  id: string;
  storageLocationId: string;
  storageLocationName: string;
  path: string;
  status: StorageStatus;
}

export interface LibraryDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  type: LibraryType;
  icon: string | null;
  layout: LibraryLayout;
  coverAspect: string;
  metadataLanguage: string;
  autoOrganize: boolean;
  watchEnabled: boolean;
  folderCount: number;
  itemCount: number;
  folders: LibraryFolderDto[];
  roleIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface StorageLocationDto {
  id: string;
  name: string;
  path: string;
  status: StorageStatus;
  readable: boolean;
  writable: boolean;
  isReadOnlyDetected: boolean;
  totalBytes: number | null;
  freeBytes: number | null;
  usedBytes: number;
  filesystemId: string | null;
  lastCheckedAt: string | null;
  libraryUsage: { libraryId: string; name: string; bytes: number }[];
}

export interface MediaCard {
  id: string;
  /** "EPISODE" só aparece em "continuar assistindo" e no histórico. */
  type: MediaType | 'EPISODE';
  /** Presentes nos cards de episódio; id = episodeId. */
  episodeId?: string;
  mediaItemId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  contentRating: string | null;
  runtimeMinutes: number | null;
  genres: string[];
  libraryId: string;
  libraryName: string;
  createdAt: string;
  progressPercent: number | null;
  isFavorite: boolean;
  isInWatchlist: boolean;
  availability: Availability;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
