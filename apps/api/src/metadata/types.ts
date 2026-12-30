/**
 * Contratos normalizados do motor de metadados multi-provedor.
 * Sem dependências de Nest, Prisma ou banco: cada adapter traduz a sua API para estes tipos.
 */
import type { ProviderHttp } from './http';

export type EngineProviderId = 'anilist' | 'kitsu' | 'jikan' | 'wikidata';
export type EngineKind = 'movie' | 'series' | 'anime';

export type ProviderErrorKind =
  /** 429 persistente. */
  | 'rate_limited'
  /** Rede, tempo esgotado ou 5xx. */
  | 'unavailable'
  | 'not_found'
  /** Corpo ilegível, HTML inesperado ou grande demais. */
  | 'bad_response'
  /** Demais códigos 4xx. */
  | 'http'
  /** Endereço fora da lista permitida; nada foi enviado a ele. */
  | 'blocked';

const MESSAGES: Record<ProviderErrorKind, string> = {
  rate_limited: 'O provedor limitou as requisições. Tente novamente em alguns minutos.',
  unavailable: 'Não foi possível falar com o provedor.',
  not_found: 'O registro não existe no provedor.',
  bad_response: 'O provedor devolveu uma resposta inesperada.',
  http: 'O provedor recusou a requisição.',
  blocked: 'Endereço não permitido para este provedor.',
};

/** Mensagens fixas: URL e corpo da resposta não são expostos. */
export class ProviderError extends Error {
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(
    readonly kind: ProviderErrorKind,
    readonly provider: EngineProviderId,
    details: { status?: number; retryAfterMs?: number } = {},
  ) {
    super(MESSAGES[kind]);
    this.name = 'ProviderError';
    this.status = details.status;
    this.retryAfterMs = details.retryAfterMs;
  }
}

/** Crédito obrigatório a exibir junto dos dados do provedor. */
export interface ProviderAttribution {
  provider: EngineProviderId;
  name: string;
  url: string;
  license: string;
  licenseUrl: string | null;
  /** Frase pronta, ex.: "Dados e imagens: AniList". */
  text: string;
}

export interface ProviderCacheEntry {
  body: string;
  expiresAt: Date;
  fetchedAt: Date;
}

/**
 * Cache persistente das respostas (a implementação em banco vem depois).
 * A chave chega prefixada com o provedor. Entradas vencidas devem ser mantidas: servem de reserva offline.
 */
export interface ProviderCacheStore {
  get(key: string): Promise<ProviderCacheEntry | null>;
  set(key: string, body: string, expiresAt: Date, fetchedAt?: Date): Promise<void>;
}

export interface ProviderSearchQuery {
  title: string;
  year: number | null;
  kind: EngineKind;
  language?: string;
  fallbackLanguage?: string;
}

/** Resultado de busca, para o casamento com o arquivo local. */
export interface ProviderCandidate {
  provider: EngineProviderId;
  externalId: string;
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  format: string | null;
  imageUrl: string | null;
  url: string | null;
  /** Outros nomes da obra (romaji, sinônimos), só para o casamento. */
  aliases?: string[];
  /** Data de estreia (AAAA-MM-DD), quando conhecida. */
  startDate?: string | null;
}

export interface ProviderImage {
  url: string;
  width: number | null;
  height: number | null;
  language: string | null;
}

export interface ProviderRating {
  source: string;
  value: number;
  scale: 10 | 100;
  votes: number | null;
  url: string | null;
}

export interface ProviderCredit {
  externalId: string;
  name: string;
  role: 'ACTOR' | 'DIRECTOR' | 'WRITER' | 'PRODUCER' | 'CREATOR';
  character: string | null;
  imageUrl: string | null;
  order: number;
}

export interface ProviderEpisode {
  seasonNumber: number;
  episodeNumber: number;
  absoluteNumber: number | null;
  title: string | null;
  originalTitle: string | null;
  overview: string | null;
  airDate: string | null;
  runtimeMinutes: number | null;
  rating: number | null;
  imageUrl: string | null;
  filler: boolean | null;
  recap: boolean | null;
  special: 'OVA' | 'ONA' | 'SPECIAL' | 'RECAP' | null;
}

export interface ProviderSeason {
  number: number;
  title: string | null;
  overview: string | null;
  imageUrl: string | null;
  episodes: ProviderEpisode[];
}

export interface ProviderRelation {
  relation: 'PREQUEL' | 'SEQUEL' | 'SIDE_STORY' | 'ALTERNATIVE' | 'SPIN_OFF' | 'OTHER';
  externalId: string;
  format: string | null;
  title: string | null;
  startDate: string | null;
  episodesCount: number | null;
}

/** Obra completa, já normalizada. */
export interface ProviderEntry {
  provider: EngineProviderId;
  externalId: string;
  url: string | null;
  format: string | null;
  kind: EngineKind | 'other';
  episodesCount: number | null;
  startDate: string | null;
  endDate: string | null;
  status: string | null;
  titles: {
    preferred: string;
    romaji: string | null;
    english: string | null;
    native: string | null;
    synonyms: string[];
  };
  overview: string | null;
  tagline: string | null;
  genres: string[];
  studios: string[];
  countries: string[];
  ageRating: string | null;
  runtimeMinutes: number | null;
  ratings: ProviderRating[];
  images: { poster: ProviderImage | null; backdrop: ProviderImage | null; logo: ProviderImage | null };
  credits: ProviderCredit[];
  seasons: ProviderSeason[];
  relations: ProviderRelation[];
  nextEpisode: { number: number; airDate: string | null } | null;
  attribution: ProviderAttribution;
  /** Há dados suficientes para gravar como identificado? (ex.: Wikidata sem resumo = false) */
  complete: boolean;
  /** Trailers informados pelo provedor. A miniatura pode estar em host fora de `imageHosts`. */
  trailers?: { site: string; id: string; url: string | null; thumbnail: string | null }[];
  /** IDs da mesma obra em outros serviços, ex.: `{ mal: '1' }`. */
  externalIds?: Record<string, string>;
}

export interface ProviderFetchOptions {
  language?: string;
  fallbackLanguage?: string;
  /** Baixar também elenco, temporadas e episódios. */
  full?: boolean;
}

export interface ProviderAdapter {
  id: EngineProviderId;
  name: string;
  kinds: readonly EngineKind[];
  /** Hosts HTTPS permitidos para requisições (nomes exatos, sem curinga). */
  hosts: readonly string[];
  /** Hosts HTTPS permitidos para imagens. */
  imageHosts: readonly string[];
  attribution: ProviderAttribution;
  search(http: ProviderHttp, query: ProviderSearchQuery): Promise<ProviderCandidate[]>;
  fetch(http: ProviderHttp, externalId: string, options?: ProviderFetchOptions): Promise<ProviderEntry>;
}
