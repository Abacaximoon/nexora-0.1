/** Regras do motor sem rede nem banco: o que preencher, o que reverter e o que guardar. */
import {
  ENGINE_PROVIDERS,
  type EngineAttribution,
  type EngineBindingEntry,
  type EngineCandidateSuggestion,
  type EngineGrouping,
  type EngineMatchStatus,
  type EngineProviderId,
  type EngineRating,
  type EngineRelated,
  type EngineTrailer,
} from '@nexora/shared';
import { sameValue, type FieldValue, type Fields } from '../tmdb/fields';
import { cumulativeOffsets, inChain, resolveMappedEpisode, type ChainEntry } from './group';
import type { EngineKind, ProviderAdapter, ProviderEntry, ProviderEpisode, ProviderRelation } from './types';

export const isEngineProvider = (value: unknown): value is EngineProviderId =>
  (ENGINE_PROVIDERS as readonly unknown[]).includes(value);

export const isEmpty = (value: unknown): boolean =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

/** Valor de um campo sem nada, para quando não havia valor anterior. */
const LIST_FIELDS = ['genres', 'studios', 'countries'];
export const blank = (field: string): FieldValue => (LIST_FIELDS.includes(field) ? [] : null);

// ---------------------------------------------------------------- campos da obra

export interface LedgerRow {
  field: string;
  value: unknown;
  originalValue: unknown;
  source: string;
}

export interface Sourced {
  value: FieldValue;
  source: EngineProviderId;
  externalId: string;
}

export interface FieldChange extends Sourced {
  field: string;
  previous: FieldValue;
}

export interface FieldRules {
  locked: readonly string[];
  ledger: readonly LedgerRow[];
  /** O usuário escolheu a obra: substitui o que já estava preenchido. */
  manualLink: boolean;
  preserveManual: boolean;
}

/** Só devolve o que deve mudar. */
export function planFields(current: Fields, remote: Record<string, Sourced>, rules: FieldRules): FieldChange[] {
  const ledger = new Map(rules.ledger.map((row) => [row.field, row]));
  return Object.entries(current).flatMap(([field, value]) => {
    const next = remote[field];
    if (!next || isEmpty(next.value) || rules.locked.includes(field)) return [];
    const known = ledger.get(field);
    if (rules.preserveManual && known && !isEngineProvider(known.source)) return [];
    if (!rules.manualLink && !isEmpty(value)) return [];
    if (sameValue(value, next.value)) return [];
    return [{ field, ...next, previous: value }];
  });
}

const year = (date: string | null) => (date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null);
export const isoDay = (date: string | null | undefined) =>
  date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : null;

/** Valores da obra: o primário manda; os de suporte só preenchem o que faltar. */
export function remoteFields(
  primary: ProviderEntry,
  supports: readonly ProviderEntry[],
  series: boolean,
): Record<string, Sourced> {
  const fields: Record<string, Sourced> = {};
  for (const entry of [primary, ...supports]) {
    const values: Fields = {
      title: entry.titles.preferred || null,
      originalTitle: entry.titles.native ?? entry.titles.romaji,
      year: year(entry.startDate),
      overview: entry.overview,
      contentRating: entry.ageRating,
      runtimeMinutes: entry.runtimeMinutes,
      genres: entry.genres,
      studios: entry.studios,
      countries: entry.countries,
      ...(series
        ? { firstAirDate: isoDay(entry.startDate), status: entry.status }
        : { releaseDate: isoDay(entry.startDate), tagline: entry.tagline }),
    };
    for (const [name, value] of Object.entries(values)) {
      if (!fields[name] && !isEmpty(value)) {
        fields[name] = { value, source: entry.provider, externalId: entry.externalId };
      }
    }
  }
  return fields;
}

// ---------------------------------------------------------------- temporadas e episódios

export interface Revert {
  from: FieldValue | boolean;
  to: FieldValue | boolean;
}
export type RowReverts = Record<string, Revert>;
export interface Reverts {
  item: RowReverts;
  seasons: Record<string, RowReverts>;
  episodes: Record<string, RowReverts>;
}
export type RowValue = FieldValue | boolean;
export type RowValues = Record<string, RowValue>;

export const emptyReverts = (): Reverts => ({ item: {}, seasons: {}, episodes: {} });

export interface RowRules {
  manualLink: boolean;
  /** O título atual saiu do nome de todos os arquivos (não foi digitado por ninguém). */
  titleFromFile?: boolean;
  /** O que o motor já gravou nesta linha. */
  previous?: RowReverts;
  /** Valor que não é do motor foi editado à mão e não se troca; o padrão é preservar. */
  preserveManual?: boolean;
}

/**
 * Temporada ou episódio: preenche o vazio; o vínculo escolhido pelo usuário também substitui o que o
 * próprio motor gravou e, sem `preserveManual`, o que foi editado. O título só é trocado se veio dos
 * arquivos ou do motor. A numeração absoluta local nunca é trocada.
 */
export function mappedEpisodeFields(
  current: RowValues,
  remote: RowValues,
  { manualLink, titleFromFile = false, previous = {}, preserveManual = true }: RowRules,
): { changes: RowValues; reverts: RowReverts } {
  const changes: RowValues = {};
  const reverts: RowReverts = { ...previous };
  for (const [name, value] of Object.entries(current)) {
    const next = remote[name];
    if (next === null || next === undefined || next === '') continue;
    if (sameValue(value as FieldValue, next as FieldValue)) continue;
    const ours = previous[name] !== undefined && previous[name].to === value;
    if (!isEmpty(value)) {
      if (name === 'absoluteNumber') {
        if (!ours) continue;
      } else if (name === 'ratingSource') {
        if (changes.rating === undefined) continue;
      } else {
        if (!manualLink) continue;
        if (!ours && (name === 'title' ? !titleFromFile : preserveManual)) continue;
      }
    }
    changes[name] = next;
    reverts[name] = { from: previous[name] ? previous[name].from : value, to: next };
  }
  return { changes, reverts };
}

/** Desfaz o que o motor gravou e continua igual; edições posteriores ficam. */
export function revertRow(current: RowValues, reverts: RowReverts | undefined): RowValues {
  const changes: RowValues = {};
  for (const [name, { from, to }] of Object.entries(reverts ?? {})) {
    if (name in current && sameValue(current[name] as FieldValue, to as FieldValue)) changes[name] = from;
  }
  return changes;
}

export interface LocalSeason {
  id: string;
  number: number;
  episodes: { id: string; number: number; absoluteNumber: number | null }[];
}

export interface EpisodeMapping {
  entry: ChainEntry;
  /** Número dentro da obra do provedor. */
  episodeNumber: number;
  /** Numeração corrida, quando há como calcular. */
  absoluteNumber: number | null;
}

export interface SeriesMapping {
  episodes: Map<string, EpisodeMapping>;
  /** Temporada local cujos episódios caem todos na mesma obra. */
  seasons: Map<string, ChainEntry>;
}

export function mapSeries(
  seasons: readonly LocalSeason[],
  entries: readonly ChainEntry[],
  grouping: EngineGrouping,
): SeriesMapping {
  const result: SeriesMapping = { episodes: new Map(), seasons: new Map() };
  const anchor = entries.find((entry) => entry.primary);
  if (!anchor) return result;
  // Obra avulsa (OVA, especial): casa só pelo número do episódio.
  const mode: EngineGrouping = inChain(anchor.format) ? grouping : 'separate';
  const offsets = mode === 'group' && entries.length > 1 ? cumulativeOffsets(entries) : null;
  for (const season of seasons) {
    const found = new Set<ChainEntry>();
    let missed = false;
    for (const episode of season.episodes) {
      // Especiais locais não recebem os episódios regulares de uma obra de temporada.
      const skip = season.number === 0 && mode === 'separate' && inChain(anchor.format);
      const mapped = skip
        ? null
        : resolveMappedEpisode(mode === 'separate' ? [anchor] : entries, {
            seasonNumber: season.number,
            episodeNumber: episode.number,
            absoluteNumber: episode.absoluteNumber,
            grouping: mode,
          });
      if (!mapped) {
        missed = true;
        continue;
      }
      const offset = offsets?.[entries.indexOf(mapped.entry)];
      result.episodes.set(episode.id, {
        ...mapped,
        absoluteNumber: offset === undefined ? null : offset + mapped.episodeNumber,
      });
      found.add(mapped.entry);
    }
    if (found.size === 1 && !missed) result.seasons.set(season.id, [...found][0]!);
    else if (!season.episodes.length) {
      const entry = entries.find((item) => item.seasonNumber === season.number);
      if (entry) result.seasons.set(season.id, entry);
    }
  }
  return result;
}

/** A que obra da cadeia o registro de um provedor de suporte corresponde. */
export function supportTarget(support: ProviderEntry, entries: readonly ChainEntry[]): ChainEntry | null {
  const anchor = entries.find((entry) => entry.primary) ?? null;
  const exact = support.startDate && entries.find((entry) => entry.startDate === support.startDate);
  if (exact) return exact;
  const started = year(support.startDate);
  const similar = entries.find(
    (entry) => year(entry.startDate) === started && started !== null && entry.episodesCount === support.episodesCount,
  );
  if (similar) return similar;
  const anchored = year(anchor?.startDate ?? null);
  return anchored !== null && started !== null && Math.abs(anchored - started) > 1 ? null : anchor;
}

export function findEpisode(
  entry: ProviderEntry | undefined,
  number: number,
  absolute: number | null,
): ProviderEpisode | undefined {
  const episodes = entry?.seasons[0]?.episodes ?? [];
  return (
    episodes.find((episode) => episode.episodeNumber === number) ??
    (absolute === null ? undefined : episodes.find((episode) => episode.absoluteNumber === absolute))
  );
}

const GENERIC_TITLE = /^(episode|epis[oó]dio)\s*#?\d+$/i;

/** Ajustes de cada provedor antes de juntar: título genérico não é título; a nota do MAL vai de 1 a 5. */
export function normalizeEpisode(episode: ProviderEpisode, provider: EngineProviderId) {
  const rating = episode.rating === null ? null : provider === 'jikan' ? episode.rating * 2 : episode.rating;
  return {
    ...episode,
    provider,
    title: episode.title && GENERIC_TITLE.test(episode.title.trim()) ? null : episode.title,
    rating: rating !== null && rating > 0 && rating <= 10 ? Math.round(rating * 100) / 100 : null,
  };
}

export interface ImageChoice {
  provider: EngineProviderId;
  url: string;
}

/** Candidatas na ordem de preferência, sem endereço vazio nem repetido. */
export function imageChoices(
  list: readonly { provider: EngineProviderId; url: string | null | undefined }[],
): ImageChoice[] {
  const seen = new Set<string>();
  return list.flatMap(({ provider, url }) => {
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{ provider, url }];
  });
}

// ---------------------------------------------------------------- linhas do banco

export interface EnginePayload {
  v: 2;
  role: 'primary' | 'support';
  /** No topo para o motor antigo (`holds`) enxergar. */
  status: EngineMatchStatus;
  manual: boolean;
  previousStatus: EngineMatchStatus | null;
  pendingAt: string | null;
  requested: string | null;
  error: string | null;
  confidence: number | null;
  engineKind: EngineKind | null;
  grouping: EngineGrouping | null;
  url: string | null;
  entries: EngineBindingEntry[];
  candidates: EngineCandidateSuggestion[];
  aliases: string[];
  attribution: EngineAttribution[];
  ratings: EngineRating[];
  trailers: EngineTrailer[];
  related: EngineRelated[];
  nextEpisode: { number: number; airDate: string | null } | null;
  reverts: Reverts;
  applied: Record<string, FieldValue>;
  original: Record<string, FieldValue>;
  /** Última tentativa de atualização automática (ISO): quem falha sempre espera um dia. */
  autoRefreshAt?: string | null;
}

export function enginePayload(value: Partial<EnginePayload> = {}): EnginePayload {
  return {
    v: 2,
    role: 'primary',
    status: 'NONE',
    manual: false,
    previousStatus: null,
    pendingAt: null,
    requested: null,
    error: null,
    confidence: null,
    engineKind: null,
    grouping: null,
    url: null,
    entries: [],
    candidates: [],
    aliases: [],
    attribution: [],
    ratings: [],
    trailers: [],
    related: [],
    nextEpisode: null,
    applied: {},
    original: {},
    ...value,
    reverts: { ...emptyReverts(), ...value.reverts },
  };
}

export function bindingEntries(chain: readonly ChainEntry[], numbered: boolean): EngineBindingEntry[] {
  return chain.map((entry) => ({
    externalId: entry.externalId,
    seasonNumber: numbered ? entry.seasonNumber : null,
    title: entry.title,
    format: entry.format,
    episodesCount: entry.episodesCount,
    startDate: entry.startDate,
    primary: entry.primary,
  }));
}

export const attributionOf = (adapter: Pick<ProviderAdapter, 'attribution'>): EngineAttribution => ({
  ...adapter.attribution,
});

const PAGES: Partial<Record<EngineProviderId, string>> = {
  anilist: 'https://anilist.co/anime/',
  jikan: 'https://myanimelist.net/anime/',
  kitsu: 'https://kitsu.app/anime/',
  wikidata: 'https://www.wikidata.org/wiki/',
};

export function relatedOf(provider: EngineProviderId, relations: readonly ProviderRelation[]): EngineRelated[] {
  return relations.map((relation) => ({
    relation: relation.relation,
    provider,
    externalId: relation.externalId,
    title: relation.title,
    format: relation.format,
    year: year(relation.startDate),
    url: PAGES[provider] ? `${PAGES[provider]}${encodeURIComponent(relation.externalId)}` : null,
  }));
}
