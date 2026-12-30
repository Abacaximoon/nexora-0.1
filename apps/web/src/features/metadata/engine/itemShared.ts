import type { EngineItemMetadata, EngineItemState, EngineMatchStatus } from '@/lib/types';

export const itemKey = (id: string) => ['metadata-engine', id] as const;
export const itemUrl = (id: string) => `/api/media/${encodeURIComponent(id)}/metadata`;

export const STATUS_LABEL: Record<EngineMatchStatus, string> = {
  NONE: 'Não identificada',
  PENDING: 'Identificando…',
  MATCHED: 'Identificada',
  AMBIGUOUS: 'Ambígua — confirme',
  NOT_FOUND: 'Sem correspondência',
  UNLINKED: 'Desvinculada',
};

export const emptyState = (): EngineItemState => ({
  status: 'NONE',
  primary: null,
  externalId: null,
  title: null,
  url: null,
  manual: false,
  confidence: null,
  error: null,
  fetchedAt: null,
  grouping: null,
  entries: [],
  providers: [],
  candidates: [],
  attribution: [],
  fields: [],
  ratings: [],
  studios: [],
  countries: [],
  trailers: [],
  related: [],
  nextEpisode: null,
  lastSyncAt: null,
});

export const pendingData = (data: EngineItemMetadata | undefined): EngineItemMetadata => ({
  history: data?.history ?? [],
  state: { ...(data?.state ?? emptyState()), status: 'PENDING', error: null },
});

export const FIELD_LABEL: Record<string, string> = {
  title: 'Título',
  originalTitle: 'Título original',
  year: 'Ano',
  overview: 'Sinopse',
  contentRating: 'Classificação',
  runtimeMinutes: 'Duração',
  genres: 'Gêneros',
  studios: 'Estúdios',
  countries: 'Países',
  firstAirDate: 'Estreia',
  releaseDate: 'Lançamento',
  status: 'Situação',
  tagline: 'Chamada',
  poster: 'Capa',
  backdrop: 'Fundo',
  rating: 'Nota',
};
