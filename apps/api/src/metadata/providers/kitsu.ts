/** Adaptador Kitsu (JSON:API). Cada obra vira uma entrada com os episódios em `seasons[0]`. */
import type { ProviderHttp } from '../http';
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderAttribution,
  type ProviderCandidate,
  type ProviderEntry,
  type ProviderEpisode,
  type ProviderImage,
  type ProviderSearchQuery,
} from '../types';
import { cleanText } from './anilist';

const BASE = 'https://kitsu.io/api/edge';
const TTL_MS = 24 * 60 * 60_000;
const IMAGE_HOSTS = ['media.kitsu.app', 'media.kitsu.io'] as const;
/** Máximo aceito pela API (acima disso responde 400). */
const PAGE_SIZE = 20;
/**
 * Teto de páginas de episódios por `fetch` (200 episódios). Obras longas (ex.: One Piece, 1400+)
 * ficam incompletas: os episódios além do teto dependem de uma atualização posterior.
 */
const MAX_EPISODE_PAGES = 10;

const ATTRIBUTION: ProviderAttribution = {
  provider: 'kitsu',
  name: 'Kitsu',
  url: 'https://kitsu.app',
  license: 'API pública do Kitsu (JSON:API)',
  licenseUrl: 'https://hummingbird-me.github.io/api-docs/',
  text: 'Dados e imagens: Kitsu',
};

type Text = string | null | undefined;
type Images = Partial<Record<'tiny' | 'small' | 'medium' | 'large' | 'original', Text>> | null | undefined;
interface Titles {
  en?: Text;
  en_us?: Text;
  en_jp?: Text;
  ja_jp?: Text;
}
interface AnimeAttributes {
  slug?: Text;
  synopsis?: Text;
  description?: Text;
  titles?: Titles | null;
  canonicalTitle?: Text;
  abbreviatedTitles?: Text[] | null;
  averageRating?: Text;
  userCount?: number | null;
  startDate?: Text;
  endDate?: Text;
  ageRating?: Text;
  subtype?: Text;
  status?: Text;
  posterImage?: Images;
  coverImage?: Images;
  episodeCount?: number | null;
  episodeLength?: number | null;
}
interface EpisodeAttributes {
  number?: number | null;
  titles?: Titles | null;
  canonicalTitle?: Text;
  synopsis?: Text;
  description?: Text;
  airdate?: Text;
  length?: number | null;
  thumbnail?: Images;
}
interface Resource<A> {
  id?: string;
  type?: string;
  attributes?: A | null;
  relationships?: Record<string, { data?: { id?: string } | null } | undefined>;
}
interface Document<D> {
  data?: D | null;
  included?: Resource<{ title?: Text; name?: Text; role?: Text }>[];
  links?: { next?: Text };
  errors?: unknown;
}

const text = (value: Text): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
const date = (value: Text): string | null => (/^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value! : null);

function imageUrl(...candidates: Text[]): string | null {
  for (const value of candidates) {
    if (typeof value !== 'string') continue;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && (IMAGE_HOSTS as readonly string[]).includes(url.hostname)) return url.href;
    } catch {
      // Endereço inválido: tenta o próximo tamanho.
    }
  }
  return null;
}

const image = (...candidates: Text[]): ProviderImage | null => {
  const url = imageUrl(...candidates);
  return url ? { url, width: null, height: null, language: null } : null;
};

const pageUrl = (id: string, slug: Text) => `https://kitsu.app/anime/${encodeURIComponent(text(slug) ?? id)}`;
const invalid = () => new ProviderError('bad_response', 'kitsu');

async function get<D>(http: ProviderHttp, path: string, cacheKey: string): Promise<Document<D> & { data: D }> {
  const { data: body } = await http.request<Document<D> | null>({
    url: `${BASE}${path}`,
    headers: { Accept: 'application/vnd.api+json' },
    cacheKey,
    ttlMs: TTL_MS,
  });
  if (!body || body.errors || !body.data) throw invalid();
  return body as Document<D> & { data: D };
}

async function search(http: ProviderHttp, query: ProviderSearchQuery): Promise<ProviderCandidate[]> {
  const title = query.title.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title || query.kind === 'series') return [];
  const { data } = await get<Resource<AnimeAttributes>[]>(
    http,
    `/anime?filter[text]=${encodeURIComponent(title)}&page[limit]=10`,
    `search:${title.normalize('NFKC').toLowerCase()}`,
  );
  if (!Array.isArray(data)) throw invalid();

  return data.flatMap(({ id, attributes }) => {
    const name = text(attributes?.canonicalTitle);
    if (!id || !/^\d{1,10}$/.test(id) || !attributes || !name) return [];
    const startDate = date(attributes.startDate);
    return [
      {
        provider: 'kitsu' as const,
        externalId: id,
        title: name,
        originalTitle: text(attributes.titles?.ja_jp) ?? text(attributes.titles?.en_jp),
        year: startDate ? Number(startDate.slice(0, 4)) : null,
        overview: cleanText(attributes.synopsis),
        format: text(attributes.subtype)?.toUpperCase() ?? null,
        imageUrl: imageUrl(attributes.posterImage?.medium, attributes.posterImage?.large),
        url: pageUrl(id, attributes.slug),
        startDate,
      },
    ];
  });
}

function episode(attributes: EpisodeAttributes): ProviderEpisode | null {
  const number = count(attributes.number);
  if (!number) return null;
  const titles = attributes.titles;
  const generic = (value: string | null) => value === null || /^episode\s+\d+$/i.test(value);
  const canonical = text(attributes.canonicalTitle);
  const better = [titles?.en_us, titles?.en, titles?.en_jp].map(text).find((value) => !generic(value));
  return {
    seasonNumber: 1,
    episodeNumber: number,
    absoluteNumber: null,
    title: generic(canonical) ? (better ?? canonical) : canonical,
    originalTitle: text(titles?.ja_jp) ?? text(titles?.en_jp),
    overview: cleanText(attributes.synopsis) ?? cleanText(attributes.description),
    airDate: date(attributes.airdate),
    runtimeMinutes: count(attributes.length),
    rating: null,
    imageUrl: imageUrl(attributes.thumbnail?.original),
    filler: null,
    recap: null,
    special: null,
  };
}

async function episodes(http: ProviderHttp, id: string): Promise<ProviderEpisode[]> {
  const byNumber = new Map<number, ProviderEpisode>();
  for (let page = 0; page < MAX_EPISODE_PAGES; page += 1) {
    const offset = page * PAGE_SIZE;
    const body = await get<Resource<EpisodeAttributes>[]>(
      http,
      `/anime/${id}/episodes?page[limit]=${PAGE_SIZE}&page[offset]=${offset}&sort=number`,
      `episodes:${id}:${offset}`,
    );
    if (!Array.isArray(body.data)) throw invalid();
    for (const resource of body.data) {
      const item = episode(resource.attributes ?? {});
      if (item && !byNumber.has(item.episodeNumber)) byNumber.set(item.episodeNumber, item);
    }
    if (!body.links?.next || body.data.length === 0) break;
  }
  return [...byNumber.values()].sort((a, b) => a.episodeNumber - b.episodeNumber);
}

/** IDs externos são complementares: uma falha aqui não descarta a obra. */
async function externalIds(http: ProviderHttp, id: string): Promise<Record<string, string>> {
  try {
    const { data } = await get<Resource<{ externalSite?: Text; externalId?: Text }>[]>(
      http,
      `/anime/${id}/mappings?page[limit]=${PAGE_SIZE}`,
      `mappings:${id}`,
    );
    const mal = data.find((item) => item.attributes?.externalSite === 'myanimelist/anime')?.attributes?.externalId;
    return mal && /^\d{1,10}$/.test(mal) ? { mal } : {};
  } catch (error) {
    if (error instanceof ProviderError) return {};
    throw error;
  }
}

export const kitsuAdapter: ProviderAdapter = {
  id: 'kitsu',
  name: 'Kitsu',
  kinds: ['anime'],
  hosts: ['kitsu.io'],
  imageHosts: IMAGE_HOSTS,
  attribution: ATTRIBUTION,
  search,
  async fetch(http, externalId, options): Promise<ProviderEntry> {
    if (!/^\d{1,10}$/.test(externalId)) throw new ProviderError('not_found', 'kitsu');
    const body = await get<Resource<AnimeAttributes>>(
      http,
      `/anime/${externalId}?include=categories,productions.company`,
      `anime:${externalId}`,
    );
    const attributes = body.data.attributes;
    const preferred = text(attributes?.canonicalTitle);
    if (!attributes || !preferred) throw invalid();

    const included = body.included ?? [];
    const genres = included.flatMap((item) => (item.type === 'categories' ? (text(item.attributes?.title) ?? []) : []));
    // Os nomes vêm em `producers`; `mediaProductions` diz o papel (studio, producer, licensor).
    const companies = new Map(
      included.flatMap((item) => (item.type === 'producers' ? [[item.id, text(item.attributes?.name)] as const] : [])),
    );
    const studios = included.flatMap((item) =>
      item.type === 'mediaProductions' && item.attributes?.role === 'studio'
        ? (companies.get(item.relationships?.company?.data?.id) ?? [])
        : [],
    );

    const url = pageUrl(externalId, attributes.slug);
    const format = text(attributes.subtype)?.toUpperCase() ?? null;
    const overview = cleanText(attributes.synopsis) ?? cleanText(attributes.description);
    const startDate = date(attributes.startDate);
    const poster = image(
      attributes.posterImage?.large,
      attributes.posterImage?.original,
      attributes.posterImage?.medium,
    );
    const score = Number(text(attributes.averageRating) ?? NaN);

    return {
      provider: 'kitsu',
      externalId,
      url,
      format,
      kind: format === 'MOVIE' ? 'movie' : 'anime',
      episodesCount: count(attributes.episodeCount),
      startDate,
      endDate: date(attributes.endDate),
      status: text(attributes.status),
      titles: {
        preferred,
        romaji: text(attributes.titles?.en_jp),
        english: text(attributes.titles?.en_us),
        native: text(attributes.titles?.ja_jp),
        synonyms: (attributes.abbreviatedTitles ?? []).flatMap((value) => text(value) ?? []),
      },
      overview,
      tagline: null,
      genres,
      studios: [...new Set(studios)],
      countries: [],
      ageRating: text(attributes.ageRating),
      runtimeMinutes: count(attributes.episodeLength),
      ratings: Number.isFinite(score)
        ? [{ source: 'Kitsu', value: Math.round(score * 100) / 1000, scale: 10, votes: attributes.userCount ?? null, url }]
        : [],
      images: {
        poster,
        backdrop: image(attributes.coverImage?.large, attributes.coverImage?.original),
        logo: null,
      },
      credits: [],
      seasons: [
        {
          number: 1,
          title: null,
          overview: null,
          imageUrl: poster?.url ?? null,
          episodes: options?.full ? await episodes(http, externalId) : [],
        },
      ],
      relations: [],
      nextEpisode: null,
      attribution: ATTRIBUTION,
      complete: Boolean(overview || (startDate && poster)),
      externalIds: await externalIds(http, externalId),
    };
  },
};
