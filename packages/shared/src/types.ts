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
export const ACCENT_COLORS = ['#ECEAE4', '#F0A3AE', '#E9B872', '#8FBCE6', '#9CCB9A'] as const;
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

// ---------- TMDB ----------

export const TMDB_LANGUAGE = 'pt-BR';

/** Aviso exigido pelos termos do TMDB onde os dados são creditados. */
export const TMDB_ATTRIBUTION = 'Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.';

export type TmdbMediaKind = 'movie' | 'tv';
export type TmdbMatchStatus = 'NONE' | 'PENDING' | 'MATCHED' | 'AMBIGUOUS' | 'NOT_FOUND' | 'UNLINKED';

/** `GET /api/admin/tmdb`. A credencial nunca é devolvida. */
export interface TmdbSettings {
  configured: boolean;
  /** 'env': definida no servidor; o painel não troca nem remove. */
  source: 'env' | 'panel' | null;
  credentialType: 'token' | 'key' | null;
  /** Há uma credencial salva que não pode ser decifrada. */
  credentialUnreadable: boolean;
  consent: boolean;
  consentedAt: string | null;
  autoEnrich: boolean;
  /** Credencial e consentimento presentes: chamadas ao TMDB liberadas. */
  ready: boolean;
  language: typeof TMDB_LANGUAGE;
  lastError: string | null;
  counts: {
    total: number;
    matched: number;
    ambiguous: number;
    notFound: number;
    unlinked: number;
    pending: number;
  };
  /** Reprocessamento em lote em andamento. */
  activeJob: { jobId: string; status: 'QUEUED' | 'RUNNING'; progress: number } | null;
  attribution: string;
}

export interface TmdbSettingsUpdate {
  consent?: boolean;
  autoEnrich?: boolean;
}

export interface TmdbTestResult {
  ok: boolean;
  message: string;
}

export interface TmdbJobRef {
  jobId: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
}

export interface TmdbSearchResult {
  tmdbId: number;
  mediaType: TmdbMediaKind;
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  /** Rota autenticada da própria API. */
  posterUrl: string | null;
}

export interface TmdbItemState {
  status: TmdbMatchStatus;
  tmdbId: number | null;
  mediaType: TmdbMediaKind | null;
  manual: boolean;
  fetchedAt: string | null;
  error: string | null;
  /**
   * Credencial e consentimento presentes. Só vem em `GET /api/media/:id` para quem pode editar
   * metadados; ausente para os demais.
   */
  ready?: boolean;
}

export type TmdbOutcome = 'matched' | 'ambiguous' | 'notFound' | 'skipped';

/** `result` de um job METADATA de uma obra (`targetId` = id da obra). */
export interface TmdbItemJobResult {
  outcome: TmdbOutcome;
}

/** `result` do reprocessamento em lote (`targetId` = "bulk"). */
export interface TmdbBulkJobResult {
  total: number;
  matched: number;
  ambiguous: number;
  notFound: number;
  skipped: number;
  failed: number;
}

export interface CommunityRating {
  /** 0 a 10. */
  average: number;
  /** null quando a fonte não informa a contagem (TVmaze). */
  votes: number | null;
  /** Presente nas respostas da API. */
  source?: MetadataProvider;
}

// ---------- TVmaze ----------

export type MetadataProvider = 'tmdb' | 'tvmaze';

/** Crédito exigido pela licença dos dados do TVmaze. */
export interface MetadataAttribution {
  provider: 'tvmaze';
  name: 'TVmaze';
  /** Página de origem. */
  url: string;
  license: 'CC BY-SA 4.0';
  licenseUrl: string;
}

export const TVMAZE_ATTRIBUTION: MetadataAttribution = {
  provider: 'tvmaze',
  name: 'TVmaze',
  url: 'https://www.tvmaze.com',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
};

export type MetadataMatchStatus = TmdbMatchStatus;

/** `GET /api/admin/tvmaze`. Não há credencial: só o consentimento. */
export interface TvmazeSettings {
  consent: boolean;
  consentedAt: string | null;
  autoEnrich: boolean;
  ready: boolean;
  lastError: string | null;
  counts: {
    /** Séries do acervo. */
    total: number;
    matched: number;
    ambiguous: number;
    notFound: number;
    unlinked: number;
    pending: number;
  };
  activeJob: { jobId: string; status: 'QUEUED' | 'RUNNING'; progress: number } | null;
  attribution: MetadataAttribution;
}

export interface TvmazeSearchResult {
  tvmazeId: number;
  title: string;
  year: number | null;
  /** Texto puro, em inglês. */
  overview: string | null;
  /** Rota autenticada da própria API. */
  posterUrl: string | null;
  network: string | null;
  language: string | null;
  /** Página no TVmaze. */
  url: string;
}

export interface TvmazeItemState {
  status: MetadataMatchStatus;
  tvmazeId: number | null;
  manual: boolean;
  fetchedAt: string | null;
  error: string | null;
  /** Só para quem pode editar metadados. */
  ready?: boolean;
}

// ---------- Episódios soltos ----------

/** Arquivo importado como "filme" que é um episódio desta série. */
export interface LooseEpisode {
  itemId: string;
  title: string;
  fileName: string;
  season: number;
  episode: number;
  /** Numeração sem temporada: confira antes de juntar. */
  absolute: boolean;
  /** O episódio já existe: o arquivo entra como outra versão. */
  exists: boolean;
}

export interface CastMember {
  id: string;
  name: string;
  character: string | null;
  role: 'ACTOR' | 'DIRECTOR' | 'WRITER';
  profileUrl: string | null;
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

// ---------- Motor de metadados (0.2.8) ----------

export const ENGINE_PROVIDERS = ['anilist', 'jikan', 'kitsu', 'wikidata'] as const;
export type EngineProviderId = (typeof ENGINE_PROVIDERS)[number];
export type EngineMediaKind = 'movie' | 'series' | 'anime';
export type EngineGrouping = 'group' | 'separate';
export type EngineMatchStatus = 'NONE' | 'PENDING' | 'MATCHED' | 'AMBIGUOUS' | 'NOT_FOUND' | 'UNLINKED';

/** O que cada provedor sem chave recebe e oferece (texto para a tela de autorização). */
export interface EngineProviderInfo {
  id: EngineProviderId;
  name: string;
  kinds: readonly EngineMediaKind[];
  /** Dados enviados na consulta (ex.: "título, ano, temporada e número do episódio"). */
  sends: string;
  url: string;
  license: string;
  licenseUrl: string | null;
}

export const ENGINE_PROVIDER_INFO: Record<EngineProviderId, EngineProviderInfo> = {
  anilist: {
    id: 'anilist',
    name: 'AniList',
    kinds: ['anime'],
    sends: 'título, ano, temporada, número do episódio e identificadores da obra no AniList',
    url: 'https://anilist.co',
    license: 'Termos de uso da API do AniList (uso não comercial)',
    licenseUrl: 'https://docs.anilist.co/guide/terms-of-use',
  },
  jikan: {
    id: 'jikan',
    name: 'Jikan (MyAnimeList)',
    kinds: ['anime'],
    sends: 'título, ano, temporada, número do episódio e identificadores da obra no MyAnimeList',
    url: 'https://jikan.moe',
    license: 'Jikan sob licença MIT; dados do MyAnimeList',
    licenseUrl: 'https://github.com/jikan-me/jikan-rest/blob/master/LICENSE',
  },
  kitsu: {
    id: 'kitsu',
    name: 'Kitsu',
    kinds: ['anime'],
    sends: 'título, ano, temporada, número do episódio e identificadores da obra no Kitsu',
    url: 'https://kitsu.app',
    license: 'API pública do Kitsu (JSON:API)',
    licenseUrl: null,
  },
  wikidata: {
    id: 'wikidata',
    name: 'Wikidata e Wikipédia',
    kinds: ['movie', 'series', 'anime'],
    sends: 'título, ano, idioma preferido e identificadores da obra no Wikidata e na Wikipédia',
    url: 'https://www.wikidata.org',
    license: 'Wikidata: CC0; textos da Wikipédia: CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
};

export interface EngineProviderSettings {
  enabled: boolean;
}

export interface EnginePriority {
  anime: EngineProviderId[];
  series: EngineProviderId[];
  movie: EngineProviderId[];
}

export interface EngineSettings {
  consent: boolean;
  consentedAt: string | null;
  autoIdentify: boolean;
  language: string;
  fallbackLanguage: string;
  fetchEpisodeImages: boolean;
  generateLocalThumbnails: boolean;
  fetchPosters: boolean;
  fetchBanners: boolean;
  autoUpdate: boolean;
  preserveManual: boolean;
  persistentCache: boolean;
  concurrency: number | 'auto';
  animeGrouping: EngineGrouping;
  priority: EnginePriority;
  providers: Record<EngineProviderId, EngineProviderSettings>;
  /** consent === true */
  ready: boolean;
  updatedAt: string | null;
}

export interface EngineSettingsUpdate {
  consent?: boolean;
  autoIdentify?: boolean;
  language?: string;
  fallbackLanguage?: string;
  fetchEpisodeImages?: boolean;
  generateLocalThumbnails?: boolean;
  fetchPosters?: boolean;
  fetchBanners?: boolean;
  autoUpdate?: boolean;
  preserveManual?: boolean;
  persistentCache?: boolean;
  concurrency?: number | 'auto';
  animeGrouping?: EngineGrouping;
  priority?: Partial<EnginePriority>;
  providers?: Partial<Record<EngineProviderId, Partial<EngineProviderSettings>>>;
}

export interface EngineProviderHealth {
  provider: EngineProviderId;
  state: 'ok' | 'degraded' | 'unavailable' | 'disabled' | 'unknown';
  checkedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  rateLimitedUntil: string | null;
}

export interface EngineDashboardStats {
  total: number;
  identified: number;
  pending: number;
  unmatched: number;
  missingImages: number;
}

export interface EngineDashboard {
  settings: EngineSettings;
  providers: EngineProviderHealth[];
  stats: EngineDashboardStats;
  legacy: {
    tvmaze: { consent: boolean; autoEnrich: boolean };
    tmdb: { configured: boolean; consent: boolean; autoEnrich: boolean };
  };
  activeJob: { id: string; status: string; progress: number; result: unknown } | null;
  cache: { entries: number; bytes: number; imagesBytes: number };
  lastSyncAt: string | null;
  errors: { at: string; provider: string | null; message: string }[];
}

export interface EngineSearchResult {
  provider: EngineProviderId;
  externalId: string;
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  format: string | null;
  imageUrl: string | null;
  url: string | null;
  confidence?: number;
}

export interface EngineSearchResponse {
  results: EngineSearchResult[];
  failed: EngineProviderId[];
}

export interface EngineBindingEntry {
  externalId: string;
  seasonNumber: number | null;
  title: string | null;
  format: string | null;
  episodesCount: number | null;
  startDate: string | null;
  primary: boolean;
}

export interface EngineAttribution {
  provider: EngineProviderId;
  name: string;
  text: string;
  url: string;
  license: string;
  licenseUrl: string | null;
}

export interface EngineCandidateSuggestion {
  provider: EngineProviderId;
  externalId: string;
  title: string;
  year: number | null;
  imageUrl: string | null;
}

export interface EngineFieldSource {
  field: string;
  source: string;
  externalId: string | null;
  confidence: number | null;
  updatedAt: string;
}

export interface EngineRating {
  source: string;
  value: number;
  scale: number;
  votes: number | null;
  url: string | null;
}

export interface EngineTrailer {
  site: string;
  id: string;
  url: string | null;
  thumbnail: string | null;
}

export interface EngineRelated {
  relation: string;
  provider: EngineProviderId;
  externalId: string;
  title: string | null;
  format: string | null;
  year: number | null;
  url: string | null;
}

export interface EngineProviderLink {
  provider: EngineProviderId;
  status: EngineMatchStatus;
  externalId: string | null;
  role: 'primary' | 'support';
  fetchedAt?: string | null;
}

export interface EngineItemState {
  status: EngineMatchStatus;
  primary: EngineProviderId | null;
  externalId: string | null;
  title: string | null;
  url: string | null;
  manual: boolean;
  confidence: number | null;
  error: string | null;
  fetchedAt: string | null;
  grouping: EngineGrouping | null;
  entries: EngineBindingEntry[];
  providers: EngineProviderLink[];
  candidates: EngineCandidateSuggestion[];
  attribution: EngineAttribution[];
  fields: EngineFieldSource[];
  ratings: EngineRating[];
  studios: string[];
  countries: string[];
  trailers: EngineTrailer[];
  related: EngineRelated[];
  nextEpisode: { number: number; airDate: string | null } | null;
  lastSyncAt: string | null;
}

export interface EngineHistoryEntry {
  id: string;
  action: string;
  provider: string | null;
  reason: string | null;
  createdAt: string;
}

export interface EngineItemMetadata {
  state: EngineItemState | null;
  history: EngineHistoryEntry[];
}

export interface EngineJobRef {
  jobId: string;
  status: string;
}

export interface EngineIdentifyInput {
  provider?: EngineProviderId;
  externalId?: string;
  year?: number | null;
  grouping?: EngineGrouping;
}

export interface EngineTestResult {
  ok: boolean;
  message: string;
  providers?: Partial<Record<EngineProviderId, boolean>>;
}
