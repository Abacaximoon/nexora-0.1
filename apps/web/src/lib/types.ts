// Espelha o contrato da API (packages/shared). Mantido local para o bundle não depender de CJS.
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

export type MediaType =
  | 'MOVIE'
  | 'SERIES'
  | 'DOCUMENTARY'
  | 'SHOW'
  | 'COURSE'
  | 'PERSONAL'
  | 'OTHER';

export type StorageStatus = 'READY' | 'READ_ONLY' | 'MISSING' | 'UNAVAILABLE';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: { id: string; name: string };
  permissions: string[];
  avatarUrl: string | null;
  preferences: {
    language: string;
    theme: string;
    accentColor: string;
    reduceMotion: boolean;
    coverSize: string;
  };
}

export interface DirectoryEntry {
  name: string;
  path: string;
  readable: boolean;
  writable: boolean;
}

export interface MediaRoot {
  name: string;
  path: string;
  readOnly: boolean;
  writable: boolean;
  readable: boolean;
  totalBytes: number | null;
  freeBytes: number | null;
  subdirectories: DirectoryEntry[];
}

export interface HardwareInfo {
  cpuCores: number;
  memoryTotalBytes: number;
  memoryFreeBytes: number;
  ffmpeg: boolean;
  ffprobe: boolean;
  gpu: { available: boolean; reason?: string };
}

export interface SetupStatus {
  needsSetup: boolean;
  serverName: string | null;
  language: string | null;
  version: string;
  availableRoots?: MediaRoot[];
  hardware?: HardwareInfo;
}

export interface LibraryFolder {
  id: string;
  storageLocationId: string;
  storageLocationName: string;
  path: string;
  status: StorageStatus;
}

export interface Library {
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
  folders: LibraryFolder[];
  roleIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface LibraryInput {
  name: string;
  description?: string;
  type: LibraryType;
  icon?: string;
  layout: LibraryLayout;
  coverAspect: string;
  metadataLanguage: string;
  autoOrganize: boolean;
  watchEnabled: boolean;
  folders: { storageLocationId: string; path?: string }[];
  roleIds: string[];
}

export interface Paged<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface LibraryUsage {
  libraryId: string;
  name: string;
  bytes: number;
}

export interface StorageLocation {
  id: string;
  name: string;
  path: string;
  status: StorageStatus;
  readable: boolean;
  writable: boolean;
  isReadOnlyDetected: boolean;
  totalBytes: number | null;
  freeBytes: number | null;
  usedBytes: number | null;
  filesystemId: string | null;
  lastCheckedAt: string | null;
  libraryUsage: LibraryUsage[];
}

export interface AdminOverview {
  version: string;
  uptimeSeconds: number;
  startedAt: string;
  system: {
    cpuCores: number;
    loadAverage: number[] | null;
    memoryTotalBytes: number;
    memoryFreeBytes: number;
    processMemoryRssBytes: number;
    hostUptimeSeconds: number;
    platform: string;
    nodeVersion: string;
    isContainer: boolean;
  };
  services: {
    name: string;
    status: 'up' | 'down' | 'degraded';
    latencyMs: number | null;
    message?: string;
  }[];
  metrics: Record<string, number | null>;
  storage: {
    locationId: string;
    name: string;
    status: StorageStatus;
    totalBytes: number | null;
    freeBytes: number | null;
    usedBytes: number | null;
    readOnly: boolean;
    libraryUsage: LibraryUsage[];
  }[];
  notes: { metric: string; status: 'unavailable'; message: string }[];
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  roleId?: string;
  role?: { id: string; name: string };
  isActive: boolean;
  lastLoginAt?: string | null;
}

export interface Role {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
}

export interface PermissionInfo {
  code: string;
  description: string;
  group: string;
}

export interface AdminSession {
  id: string;
  userId: string;
  userName: string;
  deviceName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  userName?: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  ipAddress: string | null;
  metadata: unknown;
  createdAt: string;
}

export type Availability = 'AVAILABLE' | 'UNAVAILABLE';
export type PlayableType = 'MEDIA_ITEM' | 'EPISODE';
/** "EPISODE" só aparece em "continuar assistindo" e no histórico. */
export type CardType = MediaType | 'EPISODE';

export interface MediaCardData {
  id: string;
  type: CardType;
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

export interface HomeSection {
  id: string;
  title: string;
  layout: 'POSTER' | 'BACKDROP' | 'CONTINUE';
  items: MediaCardData[];
}

export interface HomeResponse {
  sections: HomeSection[];
}

export interface SearchParams {
  q?: string;
  page?: number;
  limit?: number;
  libraryId?: string;
  type?: MediaType;
  genre?: string;
  year?: number;
  watched?: 'true' | 'false';
  sort?: 'recent' | 'title' | '-title' | 'year' | '-year';
}

export interface Progress {
  positionSeconds: number;
  durationSeconds: number;
  percentage: number;
  completed: boolean;
}

export interface AudioTrackInfo {
  id: string;
  index: number;
  codec: string;
  language: string | null;
  title: string | null;
  channels: number | null;
  isDefault: boolean;
}

interface SubtitleBase {
  id: string;
  format: string;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  isForced: boolean;
}

/** Faixa como aparece no detalhe da mídia. */
export interface SubtitleTrackInfo extends SubtitleBase {
  index: number | null;
  convertible: boolean;
}

/** Faixa como aparece na resposta de reprodução. */
export interface PlaybackSubtitle extends SubtitleBase {
  url: string | null;
}

export interface MediaFileInfo {
  id: string;
  container: string | null;
  videoCodec: string | null;
  hdrFormat: string | null;
  bitrate: number | null;
  sizeBytes: number;
  durationSeconds: number | null;
  availability: Availability;
  audioTracks: AudioTrackInfo[];
  subtitleTracks: SubtitleTrackInfo[];
}

export interface MediaVersionInfo {
  id: string;
  label: string;
  isPreferred: boolean;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  file: MediaFileInfo | null;
}

export interface Episode {
  id: string;
  seasonNumber: number;
  number: number;
  absoluteNumber: number | null;
  title: string | null;
  overview: string | null;
  airDate: string | null;
  runtimeMinutes: number | null;
  stillUrl: string | null;
  availability: Availability;
  progress: Progress | null;
}

export interface EpisodeDetail extends Episode {
  series: { id: string; title: string; libraryId: string };
  season: { id: string; number: number; title: string | null };
  versions: MediaVersionInfo[];
  playableFileId: string | null;
}

export interface Season {
  id: string;
  number: number;
  title: string | null;
  overview: string | null;
  episodeCount: number;
  episodes: Episode[];
}

export interface MediaDetail {
  id: string;
  type: MediaType;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  year: number | null;
  releaseDate: string | null;
  contentRating: string | null;
  runtimeMinutes: number | null;
  tagline: string | null;
  availability: Availability;
  libraryId: string;
  libraryName: string;
  createdAt: string;
  updatedAt: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  genres: string[];
  lockedFields: string[];
  progress: Progress | null;
  isFavorite: boolean;
  isInWatchlist: boolean;
  series: { seasons: Season[] } | null;
  versions: MediaVersionInfo[];
  playableFileId: string | null;
}

export interface PlaybackResume {
  positionSeconds: number;
  percentage: number;
  completed: boolean;
}

export interface PlaybackInfo {
  /** O backend hoje só responde DIRECT_PLAY; HLS fica preparado para a transcodificação. */
  method: 'DIRECT_PLAY' | 'HLS';
  fileId: string;
  streamUrl: string;
  container: string | null;
  mimeType: string;
  durationSeconds: number | null;
  title: string;
  subtitle: string | null;
  audioTracks: AudioTrackInfo[];
  subtitleTracks: PlaybackSubtitle[];
  chapters: { title: string | null; startSeconds: number; endSeconds: number | null }[];
  resume: PlaybackResume | null;
}

export interface HistoryItem {
  id: string;
  playedAt: string;
  positionSeconds: number;
  playableType: PlayableType;
  playableId: string;
  media: MediaCardData;
}
