/**
 * Núcleo do motor de metadados: busca, casamento, agrupamento, gravação, desfazer e histórico.
 * Sem Nest nem filas; quem chama cuida de permissões, agendamento e miniaturas.
 */
import type { PrismaClient } from '@nexora/database';
import {
  parseMediaName,
  type EngineCandidateSuggestion,
  type EngineGrouping,
  type EngineHistoryEntry,
  type EngineItemState,
  type EngineProviderId,
  type EngineSearchResponse,
  type EngineSearchResult,
  type EngineSettings,
} from '@nexora/shared';
import { eligible } from '../tmdb/enrich';
import { readPayload } from '../tmdb/state';
import {
  engineRows,
  ensureGenres,
  episodeValues,
  itemAliases,
  itemFileNames,
  itemValues,
  loadItem,
  locked,
  MAX_CREDITS,
  primaryRow,
  removeRows,
  restoreSnapshot,
  revertEngine,
  saveRow,
  seasonValues,
  setArtwork,
  titleFromFiles,
  writeCredits,
  writeEpisode,
  writeHistory,
  writeItem,
  writeLedger,
  writeSeason,
  type HistorySnapshot,
  type Item,
  type Tx,
} from './apply';
import { PrismaMetadataCache } from './cache-store';
import { engineError } from './errors';
import { buildAnimeChain, inChain, mergeEpisodeInfo, type ChainEntry, type ChainNode } from './group';
import { createProviderHttp, type ProviderHttp } from './http';
import { ENGINE_USER_AGENT, MetadataImageStore } from './images';
import { chooseMatch, scoreCandidate, type MatchQuery, type MatchResult } from './match';
import {
  attributionOf,
  bindingEntries,
  enginePayload,
  findEpisode,
  imageChoices,
  isEngineProvider,
  mapSeries,
  mappedEpisodeFields,
  normalizeEpisode,
  planFields,
  relatedOf,
  remoteFields,
  supportTarget,
  type EnginePayload,
  type ImageChoice,
  type RowValues,
  type SeriesMapping,
} from './plan';
import { readEngineSettings, recordProviderHealth, type ProviderOutcome } from './settings';
import { ProviderError } from './types';
import type { EngineKind, ProviderAdapter, ProviderCandidate, ProviderEntry } from './types';

const ANIME_PROVIDERS: readonly EngineProviderId[] = ['anilist', 'jikan', 'kitsu'];
/** Obras buscadas por cadeia. */
const MAX_CHAIN_FETCH = 10;
const MAX_SUPPORTS = 2;
const MAX_SUGGESTIONS = 6;
const EXTERNAL_ID = /^[A-Za-z0-9_-]{1,40}$/;

export type IdentifyOutcome = 'matched' | 'ambiguous' | 'notFound' | 'skipped';

export interface IdentifyInput {
  provider?: EngineProviderId;
  externalId?: string;
  year?: number | null;
  grouping?: EngineGrouping;
  auto?: boolean;
  /** Ignora o cache das respostas. */
  fresh?: boolean;
}

export interface IdentifyResult {
  outcome: IdentifyOutcome;
  provider?: EngineProviderId;
}

export interface SearchInput {
  query?: string;
  year?: number | null;
  ignoreYear?: boolean;
  provider?: EngineProviderId;
}

interface Match {
  provider: EngineProviderId;
  entry: ProviderEntry;
  confidence: number | null;
}

interface Chain {
  entries: ChainEntry[];
  works: Map<string, ProviderEntry>;
  /** Falta uma obra anterior: a numeração das temporadas não é confiável. */
  gap: boolean;
}

interface Downloads {
  poster: string | null;
  backdrop: string | null;
  seasons: Map<string, string>;
  episodes: Map<string, string>;
  photos: Map<string, string>;
  /** Provedores de onde veio alguma imagem. */
  providers: Set<EngineProviderId>;
}

/** O TMDB ou o TVmaze está buscando, ou já é o dono da obra: o automático não passa na frente. */
const heldByLegacy = (item: Item) =>
  item.externalMetadata.some(
    (row) =>
      (row.provider === 'tmdb' || row.provider === 'tvmaze') && ['PENDING', 'MATCHED'].includes(readPayload(row).status),
  );

/** Episódio que o motor nunca preencheu e que ainda não tem sinopse. Só anime traz episódios. */
const hasNewEpisodes = (item: Item, payload: EnginePayload) =>
  payload.engineKind === 'anime' &&
  (item.series?.seasons ?? []).some((season) =>
    season.episodes.some((episode) => !payload.reverts.episodes[episode.id] && !episode.overview),
  );

const fingerprint = (item: Item) => {
  const row = primaryRow(item);
  return JSON.stringify(
    row ? [row.provider, row.payload.status, row.payload.requested, row.fetchedAt.getTime()] : null,
  );
};

function kindOfItem(item: Item, requested?: EngineProviderId): EngineKind {
  if (item.type !== 'SERIES') return 'movie';
  const rows = engineRows(item);
  const anime =
    item.library.type === 'ANIME' ||
    (requested !== undefined && ANIME_PROVIDERS.includes(requested)) ||
    rows.some((row) => ANIME_PROVIDERS.includes(row.provider)) ||
    primaryRow(item)?.payload.engineKind === 'anime' ||
    itemFileNames(item).some((name) => parseMediaName(name).animeHint);
  return anime ? 'anime' : 'series';
}

/** Só OVA, especiais ou temporada 0: procura obras desse tipo, não a série de TV. */
function specialOnly(item: Item): boolean {
  const seasons = item.series?.seasons ?? [];
  return (
    (seasons.length > 0 && seasons.every((season) => season.number === 0)) ||
    itemFileNames(item).some((name) => {
      const { special } = parseMediaName(name);
      return special === 'OVA' || special === 'OAD' || special === 'ONA';
    })
  );
}

function matchQuery(item: Item, kind: EngineKind, year: number | null): MatchQuery {
  const special = kind === 'anime' && specialOnly(item);
  return {
    title: item.title,
    year,
    kind,
    aliases: item.originalTitle ? [item.originalTitle] : [],
    preferFormats:
      kind === 'movie'
        ? ['MOVIE', 'FILM']
        : kind === 'anime'
          ? special
            ? ['OVA', 'ONA', 'SPECIAL', 'OAD']
            : ['TV', 'TV_SHORT', 'ONA']
          : [],
    avoidFormats: kind === 'anime' && !special ? ['SPECIAL', 'OVA', 'MUSIC'] : [],
  };
}

const toNode = (entry: ProviderEntry): ChainNode => ({
  externalId: entry.externalId,
  format: entry.format,
  episodesCount: entry.episodesCount,
  startDate: entry.startDate,
  title: entry.titles.preferred,
  relations: entry.relations,
});

export class MetadataEngine {
  private readonly prisma: PrismaClient;
  private readonly cacheDir: string;
  private readonly adapters: Record<EngineProviderId, ProviderAdapter>;
  private readonly images: MetadataImageStore;
  private readonly userAgent: string;
  private readonly now: () => Date;
  private readonly cache: PrismaMetadataCache;
  private readonly testUrls: Partial<Record<EngineProviderId, string>>;

  constructor(deps: {
    prisma: PrismaClient;
    cacheDir: string;
    adapters: Record<EngineProviderId, ProviderAdapter>;
    now?: () => Date;
    userAgent?: string;
    imageStore?: MetadataImageStore;
    /** Simuladores dos provedores, só em testes. */
    testUrls?: Partial<Record<EngineProviderId, string>>;
  }) {
    this.prisma = deps.prisma;
    this.cacheDir = deps.cacheDir;
    this.adapters = deps.adapters;
    this.userAgent = deps.userAgent ?? ENGINE_USER_AGENT;
    this.testUrls = deps.testUrls ?? {};
    this.images =
      deps.imageStore ??
      new MetadataImageStore(deps.cacheDir, { userAgent: this.userAgent, testUrls: this.testUrls });
    this.now = deps.now ?? (() => new Date());
    this.cache = new PrismaMetadataCache(deps.prisma);
  }

  // ---------------------------------------------------------------- leitura

  async getState(mediaItemId: string): Promise<EngineItemState | null> {
    const item = await loadItem(this.prisma, mediaItemId);
    if (!item) return null;
    const rows = engineRows(item);
    const primary = rows.find((row) => row.payload.role === 'primary');
    const payload = primary?.payload ?? enginePayload();
    const matched = payload.status === 'MATCHED';
    const fetchedAt = primary && matched ? primary.fetchedAt.toISOString() : null;
    return {
      status: payload.status,
      primary: primary?.provider ?? null,
      externalId: primary?.externalId || null,
      title: payload.entries.find((entry) => entry.primary)?.title ?? null,
      url: payload.url,
      manual: payload.manual,
      confidence: payload.confidence,
      error: payload.error,
      fetchedAt,
      grouping: payload.grouping,
      entries: payload.entries,
      providers: rows.map((row) => ({
        provider: row.provider,
        status: row.payload.status,
        externalId: row.externalId || null,
        role: row.payload.role,
        fetchedAt: row.payload.status === 'MATCHED' ? row.fetchedAt.toISOString() : null,
      })),
      candidates: payload.candidates,
      // Só o que veio de vínculos ativos, sem repetir.
      attribution: [
        ...new Map(
          rows
            .filter((row) => row.payload.status === 'MATCHED')
            .flatMap((row) => row.payload.attribution)
            .map((entry) => [entry.provider, entry]),
        ).values(),
      ],
      fields: item.metadataFields.map((field) => ({
        field: field.field,
        source: field.source,
        externalId: field.externalId,
        confidence: field.confidence,
        updatedAt: field.updatedAt.toISOString(),
      })),
      ratings: payload.ratings,
      studios: item.studios,
      countries: item.countries,
      trailers: payload.trailers,
      related: payload.related,
      nextEpisode: payload.nextEpisode,
      lastSyncAt: fetchedAt,
    };
  }

  async getHistory(mediaItemId: string): Promise<EngineHistoryEntry[]> {
    const rows = await this.prisma.metadataHistory.findMany({
      where: { mediaItemId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 30,
      select: { id: true, action: true, provider: true, reason: true, createdAt: true },
    });
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  // ---------------------------------------------------------------- busca

  async search(mediaItemId: string, input: SearchInput): Promise<EngineSearchResponse> {
    const settings = await readEngineSettings(this.prisma);
    if (!settings.consent) throw engineError('METADATA_CONSENT_REQUIRED');
    const item = await this.require(mediaItemId);
    const { kind, providers } = this.providersFor(item, settings, input.provider);
    const typed = input.query?.trim();
    const year = input.ignoreYear ? null : (input.year ?? (typed ? null : item.year));
    const title = typed || item.title;
    const query = { ...matchQuery(item, kind, year), title, aliases: [] };

    const results: EngineSearchResult[] = [];
    const failed: EngineProviderId[] = [];
    for (const provider of providers) {
      const adapter = this.adapters[provider];
      let candidates: ProviderCandidate[];
      try {
        candidates = await adapter.search(this.http(adapter, settings, false), {
          title,
          year,
          kind,
          language: settings.language,
          fallbackLanguage: settings.fallbackLanguage,
        });
      } catch (error) {
        await this.providerFailed(provider, error);
        failed.push(provider);
        continue;
      }
      await this.health(provider, { ok: true });
      const ranked = candidates
        .slice(0, 10)
        .map((candidate) => ({ candidate, score: scoreCandidate(candidate, query).score }))
        .sort((a, b) => b.score - a.score);
      for (const { candidate, score } of ranked) {
        const preview = candidate.imageUrl
          ? await this.images.downloadPreview(provider, adapter.imageHosts, candidate.imageUrl)
          : null;
        results.push({
          provider,
          externalId: candidate.externalId,
          title: candidate.title,
          originalTitle: candidate.originalTitle,
          year: candidate.year,
          overview: candidate.overview,
          format: candidate.format,
          imageUrl: preview ? `/api/metadata/engine-preview/${provider}/${preview.file}` : null,
          url: candidate.url,
          confidence: Math.min(1, Math.round(score * 100) / 100),
        });
      }
    }
    return { results, failed };
  }

  // ---------------------------------------------------------------- identificação

  async identify(mediaItemId: string, input: IdentifyInput = {}): Promise<IdentifyResult> {
    return this.run(mediaItemId, input, { manualLink: Boolean(input.provider && input.externalId) });
  }

  async refresh(mediaItemId: string, user?: { id: string }): Promise<IdentifyResult> {
    return this.relink(mediaItemId, undefined, user);
  }

  async setGrouping(mediaItemId: string, grouping: EngineGrouping, user?: { id: string }): Promise<IdentifyResult> {
    return this.relink(mediaItemId, grouping, user);
  }

  private async relink(mediaItemId: string, grouping?: EngineGrouping, _user?: { id: string }) {
    const settings = await readEngineSettings(this.prisma);
    if (!settings.consent) throw engineError('METADATA_CONSENT_REQUIRED');
    const primary = primaryRow(await this.require(mediaItemId));
    // Um pedido pendente de atualização continua tendo o vínculo anterior.
    const anchor = primary?.payload.entries.find((entry) => entry.primary)?.externalId ?? primary?.externalId;
    const linked =
      primary &&
      anchor &&
      (primary.payload.status === 'MATCHED' ||
        (primary.payload.status === 'PENDING' && primary.payload.previousStatus === 'MATCHED'));
    if (!linked) throw engineError('METADATA_NOT_LINKED');
    return this.run(
      mediaItemId,
      {
        provider: primary.provider,
        externalId: anchor,
        grouping: grouping ?? primary.payload.grouping ?? settings.animeGrouping,
        fresh: true,
      },
      { manualLink: false, keepManual: primary.payload.manual },
    );
  }

  private async run(
    mediaItemId: string,
    input: IdentifyInput,
    mode: { manualLink: boolean; keepManual?: boolean },
  ): Promise<IdentifyResult> {
    const auto = input.auto === true;
    const settings = await readEngineSettings(this.prisma);
    if (!settings.consent) {
      if (auto) return { outcome: 'skipped' };
      throw engineError('METADATA_CONSENT_REQUIRED');
    }
    const item = await loadItem(this.prisma, mediaItemId);
    if (!item) {
      if (auto) return { outcome: 'skipped' };
      throw engineError('METADATA_NOT_FOUND');
    }
    const current = primaryRow(item);
    if (auto) {
      const status = current?.payload.status;
      // Escolha manual, atualização e agrupamento continuam liberados em obras do motor antigo.
      if (!eligible(item) || status === 'UNLINKED' || heldByLegacy(item)) return { outcome: 'skipped' };
      if (status === 'MATCHED') {
        // Já identificada: só volta à rede para preencher episódios que chegaram depois, na mesma obra.
        const anchor = current!.payload.entries.find((entry) => entry.primary)?.externalId;
        if (!anchor || !hasNewEpisodes(item, current!.payload)) return { outcome: 'skipped' };
        input = { ...input, provider: current!.provider, externalId: anchor, grouping: current!.payload.grouping ?? undefined };
        mode = { manualLink: false, keepManual: current!.payload.manual };
      }
    }
    if (input.externalId !== undefined && (!input.provider || !EXTERNAL_ID.test(input.externalId))) {
      throw engineError('METADATA_INVALID_INPUT', 'Informe o provedor e um identificador válido.');
    }

    let kind: EngineKind;
    let providers: EngineProviderId[];
    try {
      ({ kind, providers } = this.providersFor(item, settings, input.provider));
    } catch (error) {
      if (auto) return { outcome: 'skipped' };
      throw error;
    }
    const version = fingerprint(item);
    const fresh = input.fresh === true;
    const found = await this.find(item, settings, kind, providers, input, fresh);
    if (!('match' in found)) {
      // Todos falharam: nada se sabe sobre a obra, então nada é gravado.
      if (!found.answered) return { outcome: 'skipped' };
      return this.saveUnmatched(item, version, kind, found, auto);
    }

    const { match } = found;
    const grouping =
      kind === 'anime' ? (input.grouping ?? current?.payload.grouping ?? settings.animeGrouping) : null;
    const adapter = this.adapters[match.provider];
    const chain = await this.chain(adapter, this.http(adapter, settings, fresh), settings, match.entry, grouping);
    const supports = kind === 'anime' ? await this.supports(item, settings, providers, match, fresh) : [];
    const downloads = await this.download(item, settings, match, chain, supports, grouping ?? 'group');

    const written = await this.apply(item, version, {
      settings,
      kind,
      grouping,
      match,
      chain,
      supports,
      downloads,
      auto,
      ...mode,
    });
    if (!written) return { outcome: 'skipped' };
    await this.health(match.provider, { ok: true });
    return { outcome: 'matched', provider: match.provider };
  }

  private providersFor(item: Item, settings: EngineSettings, requested?: EngineProviderId) {
    if (requested !== undefined) {
      if (!isEngineProvider(requested) || !settings.providers[requested].enabled) {
        throw engineError('METADATA_PROVIDER_UNAVAILABLE');
      }
    }
    const kind = kindOfItem(item, requested);
    const supports = (id: EngineProviderId) => this.adapters[id].kinds.includes(kind);
    if (requested !== undefined) {
      if (!supports(requested)) throw engineError('METADATA_PROVIDER_UNSUPPORTED');
      return { kind, providers: [requested] };
    }
    const providers = settings.priority[kind].filter((id) => settings.providers[id].enabled && supports(id));
    if (!providers.length) throw engineError('METADATA_PROVIDER_UNAVAILABLE', 'Nenhum provedor ativo para esta obra.');
    return { kind, providers };
  }

  private async find(
    item: Item,
    settings: EngineSettings,
    kind: EngineKind,
    providers: EngineProviderId[],
    input: IdentifyInput,
    fresh: boolean,
  ): Promise<
    | { match: Match }
    | { answered: boolean; ambiguous: boolean; suggestions: EngineCandidateSuggestion[]; provider: EngineProviderId }
  > {
    const suggestions: EngineCandidateSuggestion[] = [];
    let answered = false;
    let ambiguous = false;
    const options = { language: settings.language, fallbackLanguage: settings.fallbackLanguage };
    for (const provider of providers) {
      const adapter = this.adapters[provider];
      const http = this.http(adapter, settings, fresh);
      try {
        let externalId = input.externalId;
        let confidence: number | null = null;
        if (externalId === undefined) {
          const query = matchQuery(item, kind, input.year ?? item.year);
          const candidates = await adapter.search(http, { title: item.title, year: query.year, kind, ...options });
          let result = chooseMatch(candidates, query);
          if (result.status !== 'MATCHED' && kind === 'anime') {
            result = await this.withAliases(adapter, http, options, candidates, query, result);
          }
          answered = true;
          if (result.status !== 'MATCHED') {
            ambiguous ||= result.status === 'AMBIGUOUS';
            for (const candidate of result.alternatives) {
              if (suggestions.length >= MAX_SUGGESTIONS) break;
              const { externalId: id, title, year } = candidate;
              suggestions.push({ provider, externalId: id, title, year, imageUrl: null });
            }
            await this.health(provider, { ok: true });
            continue;
          }
          externalId = result.best!.externalId;
          confidence = Math.min(1, Math.round(scoreCandidate(result.best!, query).score * 100) / 100);
        }
        const entry = await adapter.fetch(http, externalId, { ...options, full: true });
        return { match: { provider, entry, confidence } };
      } catch (error) {
        if (error instanceof ProviderError && error.kind === 'not_found') {
          answered = true;
          continue;
        }
        await this.providerFailed(provider, error);
      }
    }
    return { answered, ambiguous, suggestions, provider: providers[0]! };
  }

  /**
   * A busca nem sempre traz o título em romaji nem os sinônimos: confere nos detalhes dos primeiros
   * resultados antes de desistir.
   */
  private async withAliases(
    adapter: ProviderAdapter,
    http: ProviderHttp,
    options: { language: string; fallbackLanguage: string },
    candidates: ProviderCandidate[],
    query: MatchQuery,
    previous: MatchResult,
  ): Promise<MatchResult> {
    if (!candidates.length) return previous;
    const detailed = [...candidates];
    for (let index = 0; index < Math.min(3, candidates.length); index += 1) {
      try {
        const { titles } = await adapter.fetch(http, candidates[index]!.externalId, { ...options, full: false });
        const aliases = [titles.preferred, titles.romaji, titles.english, titles.native, ...titles.synonyms];
        detailed[index] = { ...candidates[index]!, aliases: aliases.filter((name): name is string => Boolean(name)) };
      } catch (error) {
        if (!(error instanceof ProviderError)) throw error;
        break;
      }
    }
    return chooseMatch(detailed, query);
  }

  private async chain(
    adapter: ProviderAdapter,
    http: ProviderHttp,
    settings: EngineSettings,
    anchor: ProviderEntry,
    grouping: EngineGrouping | null,
  ): Promise<Chain> {
    const works = new Map([[anchor.externalId, anchor]]);
    let gap = false;
    if (grouping === 'group' && inChain(anchor.format)) {
      const queue = [anchor];
      const seen = new Set([anchor.externalId]);
      for (let index = 0; index < queue.length; index += 1) {
        // Temporadas anteriores primeiro: sem elas a numeração sai errada.
        const links = queue[index]!.relations
          .filter((r) => r.relation === 'PREQUEL' || r.relation === 'SEQUEL')
          .sort((a, b) => Number(a.relation === 'SEQUEL') - Number(b.relation === 'SEQUEL'));
        for (const link of links) {
          // Alguns provedores não informam o formato na relação ("ANIME"): só o detalhe diz.
          const unknown = link.format === null || link.format === 'ANIME';
          if (seen.has(link.externalId) || !(unknown || inChain(link.format))) continue;
          if (seen.size >= MAX_CHAIN_FETCH) {
            gap ||= link.relation === 'PREQUEL';
            continue;
          }
          seen.add(link.externalId);
          try {
            const entry = await adapter.fetch(http, link.externalId, {
              language: settings.language,
              fallbackLanguage: settings.fallbackLanguage,
              full: true,
            });
            works.set(entry.externalId, entry);
            queue.push(entry);
          } catch (error) {
            await this.providerFailed(adapter.id, error);
            if (!(error instanceof ProviderError) || error.kind !== 'not_found') gap ||= link.relation === 'PREQUEL';
          }
        }
      }
    }
    const nodes = new Map([...works].map(([id, entry]) => [id, toNode(entry)]));
    const { entries } = buildAnimeChain(anchor.externalId, nodes, grouping ?? 'separate');
    return { entries, works, gap };
  }

  private async supports(
    item: Item,
    settings: EngineSettings,
    providers: EngineProviderId[],
    match: Match,
    fresh: boolean,
  ): Promise<Match[]> {
    const options = { language: settings.language, fallbackLanguage: settings.fallbackLanguage };
    const others = settings.priority.anime
      .filter((id) => id !== match.provider && settings.providers[id].enabled && this.adapters[id].kinds.includes('anime'))
      .slice(0, MAX_SUPPORTS);
    const found: Match[] = [];
    // O ano é o da obra escolhida: numa troca manual, o do catálogo ainda é o da anterior.
    const year = match.entry.startDate ? Number(match.entry.startDate.slice(0, 4)) : item.year;
    for (const provider of others) {
      const adapter = this.adapters[provider];
      const http = this.http(adapter, settings, fresh);
      const query = matchQuery(item, 'anime', year);
      try {
        const candidates = await adapter.search(http, { title: item.title, year, kind: 'anime', ...options });
        let result = chooseMatch(candidates, query);
        if (result.status !== 'MATCHED') {
          result = await this.withAliases(adapter, http, options, candidates, query, result);
        }
        if (result.status !== 'MATCHED') continue;
        const entry = await adapter.fetch(http, result.best!.externalId, { ...options, full: true });
        // Outra obra com o mesmo nome não pode misturar dados.
        const years = [entry.startDate, match.entry.startDate].map((date) => (date ? Number(date.slice(0, 4)) : null));
        if (years[0] !== null && years[1] !== null && Math.abs(years[0]! - years[1]!) > 1) continue;
        found.push({ provider, entry, confidence: null });
        await this.health(provider, { ok: true });
      } catch (error) {
        await this.providerFailed(provider, error);
      }
    }
    return found;
  }

  // ---------------------------------------------------------------- imagens

  /** Baixa antes da transação; só o primeiro candidato que der certo de cada lugar. */
  private async download(
    item: Item,
    settings: EngineSettings,
    match: Match,
    chain: Chain,
    supports: Match[],
    grouping: EngineGrouping,
  ): Promise<Downloads> {
    const providers = new Set<EngineProviderId>();
    const first = async (choices: ImageChoice[]) => {
      for (const { provider, url } of choices) {
        const stored = await this.images.downloadArtwork(provider, this.adapters[provider].imageHosts, url);
        if (stored) {
          providers.add(provider);
          return stored.localPath;
        }
      }
      return null;
    };
    const work = [match, ...supports];
    const result: Downloads = {
      poster: settings.fetchPosters
        ? await first(imageChoices(work.map((m) => ({ provider: m.provider, url: m.entry.images.poster?.url }))))
        : null,
      backdrop: settings.fetchBanners
        ? await first(imageChoices(work.map((m) => ({ provider: m.provider, url: m.entry.images.backdrop?.url }))))
        : null,
      seasons: new Map(),
      episodes: new Map(),
      photos: new Map(),
      providers,
    };

    if (item.series && !chain.gap) {
      const mapping = mapSeries(item.series.seasons, chain.entries, grouping);
      for (const [seasonId, entry] of mapping.seasons) {
        if (!settings.fetchPosters) break;
        const remote = chain.works.get(entry.externalId);
        // A capa da obra vem antes: a imagem da "temporada" de alguns provedores é o banner.
        const url = remote?.images.poster?.url ?? remote?.seasons[0]?.imageUrl;
        const stored = await first(imageChoices([{ provider: match.provider, url }]));
        if (stored) result.seasons.set(seasonId, stored);
      }
      if (settings.fetchEpisodeImages) {
        const list = [...mapping.episodes.keys()];
        const next = async () => {
          for (let id = list.pop(); id !== undefined; id = list.pop()) {
            const episodes = this.remoteEpisodes(mapping, id, match, chain, supports);
            const stored = await first(
              imageChoices(episodes.map((episode) => ({ provider: episode.provider, url: episode.imageUrl }))),
            );
            if (stored) result.episodes.set(id, stored);
          }
        };
        await Promise.all([next(), next(), next(), next()]);
      }
    }

    for (const m of work) {
      for (const credit of m.entry.credits.slice(0, MAX_CREDITS)) {
        const stored = await first(imageChoices([{ provider: m.provider, url: credit.imageUrl }]));
        if (stored) result.photos.set(`${m.provider}:${credit.externalId}`, stored);
      }
    }
    return result;
  }

  /** O episódio do primário e os de suporte correspondentes, na ordem de preferência. */
  private remoteEpisodes(mapping: SeriesMapping, episodeId: string, match: Match, chain: Chain, supports: Match[]) {
    const mapped = mapping.episodes.get(episodeId)!;
    const primary = findEpisode(
      chain.works.get(mapped.entry.externalId),
      mapped.episodeNumber,
      mapped.absoluteNumber,
    );
    const others = supports.flatMap((support) => {
      if (supportTarget(support.entry, chain.entries)?.externalId !== mapped.entry.externalId) return [];
      const episode = findEpisode(support.entry, mapped.episodeNumber, null);
      return episode ? [normalizeEpisode(episode, support.provider)] : [];
    });
    return primary ? [normalizeEpisode(primary, match.provider), ...others] : others;
  }

  // ---------------------------------------------------------------- gravação

  private async saveUnmatched(
    item: Item,
    version: string,
    kind: EngineKind,
    found: { ambiguous: boolean; suggestions: EngineCandidateSuggestion[]; provider: EngineProviderId },
    auto: boolean,
  ): Promise<IdentifyResult> {
    const outcome = found.ambiguous ? 'ambiguous' : 'notFound';
    const written = await locked(this.prisma, item.id, item.libraryId, async (tx) => {
      const current = await loadItem(tx, item.id);
      if (!current || fingerprint(current) !== version || (auto && heldByLegacy(current))) return false;
      const primary = primaryRow(current);
      const status = primary?.payload.status;
      // Um vínculo existente não se perde porque uma nova busca não achou nada.
      if (status === 'MATCHED' || (status === 'PENDING' && primary!.payload.previousStatus === 'MATCHED')) return true;
      await removeRows(tx, item.id, engineRows(current).map((row) => row.provider));
      await saveRow(
        tx,
        item.id,
        found.provider,
        '',
        enginePayload({
          status: found.ambiguous ? 'AMBIGUOUS' : 'NOT_FOUND',
          engineKind: kind,
          candidates: found.suggestions,
          aliases: primary?.payload.aliases ?? [],
        }),
        this.now(),
      );
      return true;
    });
    return written ? { outcome, provider: found.provider } : { outcome: 'skipped' };
  }

  private async apply(
    item: Item,
    version: string,
    data: {
      settings: EngineSettings;
      kind: EngineKind;
      grouping: EngineGrouping | null;
      match: Match;
      chain: Chain;
      supports: Match[];
      downloads: Downloads;
      auto: boolean;
      manualLink: boolean;
      keepManual?: boolean;
    },
  ): Promise<boolean> {
    return locked(this.prisma, item.id, item.libraryId, async (tx) => {
      const current = await loadItem(tx, item.id);
      // Enquanto a rede era consultada, o vínculo pode ter mudado.
      if (!current || current.libraryId !== item.libraryId || fingerprint(current) !== version) return false;
      if (data.auto && heldByLegacy(current)) return false;
      await this.write(tx, current, data);
      return true;
    });
  }

  private async write(tx: Tx, loaded: Item, data: Parameters<MetadataEngine['apply']>[2]): Promise<void> {
    const { settings, kind, grouping, match, chain, supports, downloads, manualLink } = data;
    const adapter = this.adapters[match.provider];
    const anchorId = match.entry.externalId;
    const previous = primaryRow(loaded);
    const previousAnchor = previous?.payload.entries.find((entry) => entry.primary)?.externalId;
    const relinked =
      previousAnchor !== undefined && (previous!.provider !== match.provider || previousAnchor !== anchorId);
    const regrouped = !relinked && previousAnchor !== undefined && previous!.payload.grouping !== grouping;

    await writeHistory(tx, loaded, {
      action: manualLink ? 'link' : 'apply',
      provider: match.provider,
      reason: manualLink
        ? 'Obra escolhida manualmente'
        : data.keepManual !== undefined
          ? 'Atualização'
          : 'Identificação automática',
    });

    let item = loaded;
    if (previous && (relinked || regrouped)) {
      // Nada do registro anterior pode sobrar.
      await revertEngine(tx, item, previous.payload, { work: relinked, episodes: true });
      item = (await loadItem(tx, item.id))!;
    }
    const reverts =
      previous && !relinked && !regrouped
        ? structuredClone(previous.payload.reverts)
        : enginePayload().reverts;
    const used = new Set<EngineProviderId>([match.provider, ...downloads.providers]);

    // Obra
    const series = item.type === 'SERIES';
    const entries = supports.map((support) => support.entry);
    const changes = planFields(itemValues(item), remoteFields(match.entry, entries, series), {
      locked: item.lockedFields,
      ledger: item.metadataFields,
      manualLink,
      preserveManual: settings.preserveManual,
    });
    const genres = changes.find((change) => change.field === 'genres');
    if (genres) {
      genres.value = await ensureGenres(tx, genres.value as string[]);
    }
    const values = Object.fromEntries(changes.map((change) => [change.field, change.value]));
    const aliases = itemAliases(item, (values.title as string | undefined) ?? item.title);
    await writeItem(tx, item, values, aliases);
    await writeLedger(tx, item.id, changes, match.confidence);
    for (const change of changes) used.add(change.source);

    if (downloads.poster) await setArtwork(tx, { mediaItemId: item.id }, 'POSTER', downloads.poster);
    if (downloads.backdrop) await setArtwork(tx, { mediaItemId: item.id }, 'BACKDROP', downloads.backdrop);

    // Elenco
    let position = 0;
    for (const source of [match, ...supports]) {
      const written = await writeCredits(
        tx,
        item.id,
        source.provider,
        source.entry.credits.slice(0, MAX_CREDITS),
        downloads.photos,
        { replace: manualLink, start: position },
      );
      position += written;
      if (written) used.add(source.provider);
    }

    // Temporadas e episódios
    if (item.series && !chain.gap) {
      const mapping = mapSeries(item.series.seasons, chain.entries, grouping ?? 'group');
      for (const season of item.series.seasons) {
        const entry = mapping.seasons.get(season.id);
        const remote = entry && chain.works.get(entry.externalId)?.seasons[0];
        if (remote) {
          const result = mappedEpisodeFields(
            seasonValues(season),
            { title: remote.title, overview: remote.overview },
            { manualLink, preserveManual: settings.preserveManual, previous: reverts.seasons[season.id] },
          );
          await writeSeason(tx, season.id, result.changes);
          if (Object.keys(result.reverts).length) reverts.seasons[season.id] = result.reverts;
        }
        const poster = downloads.seasons.get(season.id);
        if (poster) await setArtwork(tx, { seasonId: season.id }, 'POSTER', poster);

        for (const episode of season.episodes) {
          const mapped = mapping.episodes.get(episode.id);
          if (!mapped) continue;
          const [primary, ...others] = this.remoteEpisodes(mapping, episode.id, match, chain, supports);
          if (primary) {
            const merged = mergeEpisodeInfo(primary, others);
            const remoteValues: RowValues = {
              title: merged.title ?? null,
              originalTitle: merged.originalTitle ?? null,
              overview: merged.overview ?? null,
              airDate: merged.airDate?.slice(0, 10) ?? null,
              runtimeMinutes: merged.runtimeMinutes ?? null,
              absoluteNumber: mapped.absoluteNumber,
              filler: merged.filler ?? null,
              recap: merged.recap ?? null,
              special: merged.special ?? null,
              rating: merged.rating ?? null,
              ratingSource: merged.sources.rating ?? null,
            };
            const result = mappedEpisodeFields(episodeValues(episode), remoteValues, {
              manualLink,
              preserveManual: settings.preserveManual,
              titleFromFile: titleFromFiles(episode),
              previous: reverts.episodes[episode.id],
            });
            await writeEpisode(tx, episode.id, result.changes);
            if (Object.keys(result.reverts).length) reverts.episodes[episode.id] = result.reverts;
            for (const name of Object.keys(result.changes)) {
              const source = merged.sources[name];
              if (isEngineProvider(source)) used.add(source);
            }
          }
          const still = downloads.episodes.get(episode.id);
          if (still) await setArtwork(tx, { episodeId: episode.id }, 'THUMBNAIL', still);
        }
      }
    }

    // Linhas
    const at = this.now();
    for (const support of supports) if (support.entry.ratings.length) used.add(support.provider);
    const contributed = supports.filter((support) => used.has(support.provider));
    await removeRows(
      tx,
      item.id,
      engineRows(item)
        .map((row) => row.provider)
        .filter((id) => id !== match.provider && !contributed.some((s) => s.provider === id)),
    );
    const applied = { ...(relinked ? {} : previous?.payload.applied), ...values };
    const primary: EnginePayload = enginePayload({
      status: 'MATCHED',
      manual: data.keepManual ?? manualLink,
      confidence: match.confidence ?? (relinked ? null : (previous?.payload.confidence ?? null)),
      engineKind: kind,
      grouping,
      url: match.entry.url,
      entries: bindingEntries(chain.entries, grouping === 'group'),
      aliases,
      attribution: [match, ...contributed].map((source) => attributionOf(this.adapters[source.provider])),
      ratings: [match, ...contributed].flatMap((source) => source.entry.ratings),
      trailers: (match.entry.trailers ?? []).map((trailer) => ({ ...trailer })),
      related: relatedOf(match.provider, match.entry.relations),
      nextEpisode: match.entry.nextEpisode,
      reverts,
      applied,
    });
    await saveRow(tx, item.id, adapter.id, anchorId, primary, at);
    for (const support of contributed) {
      const payload = enginePayload({
        role: 'support',
        status: 'MATCHED',
        engineKind: kind,
        url: support.entry.url,
        entries: [
          {
            externalId: support.entry.externalId,
            seasonNumber: null,
            title: support.entry.titles.preferred,
            format: support.entry.format,
            episodesCount: support.entry.episodesCount,
            startDate: support.entry.startDate,
            primary: true,
          },
        ],
        attribution: [attributionOf(this.adapters[support.provider])],
      });
      await saveRow(tx, item.id, support.provider, support.entry.externalId, payload, at);
    }
  }

  // ---------------------------------------------------------------- desfazer e histórico

  /** Regenerar as miniaturas locais fica por conta de quem chama. */
  async unlink(mediaItemId: string, _user?: { id: string }): Promise<void> {
    const found = await this.require(mediaItemId);
    await locked(this.prisma, mediaItemId, found.libraryId, async (tx) => {
      const item = await loadItem(tx, mediaItemId);
      if (!item) throw engineError('METADATA_NOT_FOUND');
      const rows = engineRows(item);
      const primary = rows.find((row) => row.payload.role === 'primary');
      if (!primary || !['MATCHED', 'PENDING', 'AMBIGUOUS', 'NOT_FOUND'].includes(primary.payload.status)) {
        throw engineError('METADATA_NOT_LINKED');
      }
      await writeHistory(tx, item, { action: 'unlink', provider: primary.provider, reason: 'Vínculo desfeito' });
      await revertEngine(tx, item, primary.payload, { work: true, episodes: true });
      await removeRows(tx, item.id, rows.filter((row) => row !== primary).map((row) => row.provider));
      await saveRow(
        tx,
        item.id,
        primary.provider,
        '',
        enginePayload({
          status: 'UNLINKED',
          engineKind: primary.payload.engineKind,
          grouping: primary.payload.grouping,
          aliases: primary.payload.aliases,
        }),
        this.now(),
      );
    });
  }

  async restoreHistory(mediaItemId: string, historyId: string, _user?: { id: string }): Promise<EngineItemState | null> {
    const found = await this.require(mediaItemId);
    await locked(this.prisma, mediaItemId, found.libraryId, async (tx) => {
      const history = await tx.metadataHistory.findFirst({ where: { id: historyId, mediaItemId } });
      if (!history) throw engineError('METADATA_HISTORY_NOT_FOUND');
      const item = await loadItem(tx, mediaItemId);
      if (!item) throw engineError('METADATA_NOT_FOUND');
      await writeHistory(tx, item, { action: 'restore', provider: history.provider, reason: 'Histórico restaurado' });
      await restoreSnapshot(tx, item, history.snapshot as unknown as HistorySnapshot, this.cacheDir);
    });
    return this.getState(mediaItemId);
  }

  // ---------------------------------------------------------------- apoio

  private async require(id: string): Promise<Item> {
    const item = await loadItem(this.prisma, id);
    if (!item) throw engineError('METADATA_NOT_FOUND');
    return item;
  }

  private http(adapter: ProviderAdapter, settings: EngineSettings, fresh: boolean): ProviderHttp {
    return createProviderHttp(adapter, {
      userAgent: this.userAgent,
      cache: settings.persistentCache && !fresh ? this.cache : undefined,
      testBaseUrl: this.testUrls[adapter.id],
    });
  }

  /** A saúde é informativa: falhar ao gravá-la não desfaz o resto. */
  private async health(provider: EngineProviderId, outcome: ProviderOutcome): Promise<void> {
    await recordProviderHealth(this.prisma, provider, outcome).catch(() => undefined);
  }

  private async providerFailed(provider: EngineProviderId, error: unknown): Promise<void> {
    if (!(error instanceof ProviderError)) throw error;
    if (error.kind === 'not_found') return;
    const limited = error.kind === 'rate_limited';
    await this.health(provider, {
      ok: false,
      error: error.message,
      rateLimitedUntil: limited
        ? new Date(this.now().getTime() + (error.retryAfterMs ?? 60_000)).toISOString()
        : null,
    });
  }
}
