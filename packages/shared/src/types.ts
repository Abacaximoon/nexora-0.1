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

export const UI_VARIANTS = ['MINIMAL', 'BETA'] as const;
export type UiVariant = (typeof UI_VARIANTS)[number];

/** Vale enquanto o administrador não definir outro padrão. */
export const DEFAULT_UI_VARIANT: UiVariant = 'MINIMAL';

/** Cores de destaque aceitas em `PATCH /api/auth/preferences`; a primeira é o padrão. */
export const ACCENT_COLORS = ['#397BFF', '#895CFF', '#5F6CFF', '#32D296'] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];

/** Também é o default da coluna `UserPreference.accentColor`. */
export const DEFAULT_ACCENT_COLOR: AccentColor = ACCENT_COLORS[0];

/** `REVIEW`: duplicado vai para a caixa de entrada; `SKIP`: o envio é descartado como duplicado. */
export const DUPLICATE_POLICIES = ['REVIEW', 'SKIP'] as const;
export type DuplicatePolicy = (typeof DUPLICATE_POLICIES)[number];

/** `POST /api/libraries/move`. */
export interface MoveMediaInput {
  mediaItemIds: string[];
  libraryId: string;
}

/** `PATCH /api/libraries/batch`: omitido mantém, `null` limpa. */
export interface BatchMetadataInput {
  mediaItemIds: string[];
  year?: number | null;
  contentRating?: string | null;
  overview?: string | null;
}

/** Campos omitidos não mudam; `null` volta ao padrão. Ao menos um é obrigatório. */
export interface UpdatePreferencesInput {
  uiVariant?: UiVariant | null;
  accentColor?: AccentColor | null;
  reduceMotion?: boolean | null;
  /** null = biblioteca de sistema. */
  defaultLibraryId?: string | null;
  hideEmptySystemLibrary?: boolean;
  duplicatePolicy?: DuplicatePolicy;
}

/** Próximo episódio disponível, devolvido por `GET /api/episodes/:id/playback`. */
export interface NextEpisodeSummary {
  id: string;
  title: string | null;
  seasonNumber: number;
  number: number;
  /** Duração do arquivo que seria reproduzido. */
  durationSeconds: number | null;
  /** Duração informada nos metadados. */
  runtimeMinutes: number | null;
  /** Progresso do próprio usuário. */
  progress: { positionSeconds: number; durationSeconds: number; percentage: number; completed: boolean } | null;
}

export interface UserPreferences {
  language: string;
  theme: string;
  accentColor: string;
  reduceMotion: boolean;
  coverSize: string;
  /** Interface a exibir: a escolha do usuário ou, sem ela, o padrão do servidor. */
  uiVariant: UiVariant;
  /** Escolha explícita do usuário; null = segue o padrão do servidor. */
  uiVariantOverride: UiVariant | null;
  /** Destino de envios sem biblioteca; null = biblioteca de sistema. */
  defaultLibraryId: string | null;
  hideEmptySystemLibrary: boolean;
  duplicatePolicy: DuplicatePolicy;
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

/** Resposta de POST /api/setup/skip (modo de teste). A senha só é entregue aqui. */
export interface SetupSkipResponse {
  user: SessionUser;
  credentials: { email: string; password: string };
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
  /** "Não classificados": protegida contra exclusão, renomeação e troca de tipo ou pastas. */
  isSystem: boolean;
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
