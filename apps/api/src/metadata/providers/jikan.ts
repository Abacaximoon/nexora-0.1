/**
 * Jikan v4 (dados do MyAnimeList): anime, provedor secundário.
 * Cada registro do MAL é uma obra própria; os episódios vão em `seasons[0]`.
 */
import type { ProviderHttp } from '../http';
import { ProviderError } from '../types';
import type {
  ProviderAdapter,
  ProviderAttribution,
  ProviderCandidate,
  ProviderEntry,
  ProviderEpisode,
  ProviderImage,
  ProviderRelation,
} from '../types';

const BASE = 'https://api.jikan.moe/v4';
const IMAGE_HOST = 'cdn.myanimelist.net';
const TTL_MS = 24 * 60 * 60_000;
const MAX_EPISODE_PAGES = 12;

const attribution: ProviderAttribution = {
  provider: 'jikan',
  name: 'Jikan',
  url: 'https://jikan.moe',
  license: 'Jikan é software livre (MIT); dados do MyAnimeList',
  licenseUrl: 'https://github.com/jikan-me/jikan-rest/blob/master/LICENSE',
  text: 'Dados e imagens: MyAnimeList via Jikan',
};

interface Named {
  mal_id?: number;
  name?: string | null;
}

interface JikanImageSet {
  image_url?: string | null;
  large_image_url?: string | null;
}

interface JikanAnime {
  mal_id?: number;
  url?: string | null;
  images?: { jpg?: JikanImageSet; webp?: JikanImageSet };
  trailer?: { youtube_id?: string | null; url?: string | null; images?: { maximum_image_url?: string | null } } | null;
  title?: string | null;
  title_english?: string | null;
  title_japanese?: string | null;
  title_synonyms?: string[];
  type?: string | null;
  episodes?: number | null;
  status?: string | null;
  aired?: { from?: string | null; to?: string | null };
  duration?: string | null;
  rating?: string | null;
  score?: number | null;
  scored_by?: number | null;
  synopsis?: string | null;
  year?: number | null;
  studios?: Named[];
  producers?: Named[];
  genres?: Named[];
  themes?: Named[];
  demographics?: Named[];
  relations?: { relation?: string; entry?: { mal_id?: number; type?: string; name?: string | null }[] }[];
}

interface JikanEpisode {
  mal_id?: number;
  title?: string | null;
  title_japanese?: string | null;
  /** A API escreve "romanji"; a grafia correta fica como reserva. */
  title_romanji?: string | null;
  title_romaji?: string | null;
  aired?: string | null;
  score?: number | null;
  filler?: boolean | null;
  recap?: boolean | null;
}

interface Page<T> {
  data?: T;
  pagination?: { has_next_page?: boolean };
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
/** O Jikan usa 0 quando não há nota. */
const positive = (value: unknown): number | null => (typeof value === 'number' && value > 0 ? value : null);
const day = (value: unknown): string | null =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
const names = (...lists: (Named[] | undefined)[]): string[] => [
  ...new Set(lists.flatMap((list) => list ?? []).flatMap((item) => text(item.name) ?? [])),
];

function synopsis(value: unknown): string | null {
  return text(typeof value === 'string' ? value.replace(/\[Written by MAL Rewrite\]/gi, '') : null);
}

function imageUrl(anime: JikanAnime): string | null {
  const { webp, jpg } = anime.images ?? {};
  for (const address of [webp?.large_image_url, jpg?.large_image_url, jpg?.image_url]) {
    if (!address) continue;
    try {
      const url = new URL(address);
      if (url.protocol === 'https:' && url.hostname === IMAGE_HOST) return url.href;
    } catch {
      // Endereço inválido: tenta o próximo.
    }
  }
  return null;
}

/** "24 min per ep" → 24; "1 hr 55 min" → 115; "Unknown" ou só segundos → null. */
function minutes(duration: unknown): number | null {
  if (typeof duration !== 'string') return null;
  const hours = Number(/(\d+)\s*hr/.exec(duration)?.[1] ?? 0);
  const mins = Number(/(\d+)\s*min/.exec(duration)?.[1] ?? 0);
  return hours * 60 + mins || null;
}

const RELATIONS: Record<string, ProviderRelation['relation']> = {
  prequel: 'PREQUEL',
  sequel: 'SEQUEL',
  'side story': 'SIDE_STORY',
  'alternative version': 'ALTERNATIVE',
  'alternative setting': 'ALTERNATIVE',
  'spin-off': 'SPIN_OFF',
};

function relations(anime: JikanAnime): ProviderRelation[] {
  return (anime.relations ?? []).flatMap((group) =>
    (group.entry ?? [])
      .filter((item) => item.type === 'anime' && item.mal_id)
      .map((item) => ({
        relation: RELATIONS[group.relation?.toLowerCase() ?? ''] ?? 'OTHER',
        externalId: String(item.mal_id),
        format: item.type?.toUpperCase() ?? null,
        title: text(item.name),
        startDate: null,
        episodesCount: null,
      })),
  );
}

function episode(raw: JikanEpisode, index: number): ProviderEpisode {
  const number = positive(raw.mal_id) ?? index + 1;
  const romaji = text(raw.title_romanji) ?? text(raw.title_romaji);
  const japanese = text(raw.title_japanese);
  const titles = [text(raw.title), romaji, japanese].filter((title): title is string => title !== null);
  const recap = typeof raw.recap === 'boolean' ? raw.recap : null;
  return {
    seasonNumber: 1,
    episodeNumber: number,
    absoluteNumber: null,
    title: titles.find((title) => !/^episode\s*\d+$/i.test(title)) ?? titles[0] ?? null,
    originalTitle: japanese ?? romaji,
    overview: null,
    airDate: day(raw.aired),
    runtimeMinutes: null,
    // Enquete de episódios do MAL: escala de 1 a 5.
    rating: positive(raw.score),
    imageUrl: null,
    filler: typeof raw.filler === 'boolean' ? raw.filler : null,
    recap,
    special: recap ? 'RECAP' : null,
  };
}

async function episodes(http: ProviderHttp, id: string): Promise<ProviderEpisode[]> {
  const all: JikanEpisode[] = [];
  for (let page = 1; page <= MAX_EPISODE_PAGES; page += 1) {
    let body: Page<JikanEpisode[]>;
    try {
      ({ data: body } = await http.request<Page<JikanEpisode[]>>({
        url: `${BASE}/anime/${id}/episodes?page=${page}`,
        cacheKey: `episodes:${id}:${page}`,
        ttlMs: TTL_MS,
      }));
    } catch (error) {
      // A obra existe (o /full respondeu): 404 aqui é só ausência de episódios.
      if (error instanceof ProviderError && error.kind === 'not_found') break;
      throw error;
    }
    if (!Array.isArray(body?.data)) throw new ProviderError('bad_response', 'jikan');
    all.push(...body.data);
    if (!body.pagination?.has_next_page) break;
  }
  return all.map(episode);
}

function candidate(anime: JikanAnime): ProviderCandidate | null {
  const title = text(anime.title_english) ?? text(anime.title) ?? text(anime.title_japanese);
  if (!anime.mal_id || !title) return null;
  const startDate = day(anime.aired?.from);
  return {
    provider: 'jikan',
    externalId: String(anime.mal_id),
    title,
    originalTitle: text(anime.title_japanese) ?? text(anime.title),
    year: anime.year ?? (startDate ? Number(startDate.slice(0, 4)) : null),
    overview: synopsis(anime.synopsis),
    format: anime.type?.toUpperCase() ?? null,
    imageUrl: imageUrl(anime),
    url: text(anime.url),
    startDate,
  };
}

function entry(anime: JikanAnime, list: ProviderEpisode[]): ProviderEntry {
  const id = String(anime.mal_id);
  const english = text(anime.title_english);
  const romaji = text(anime.title);
  const native = text(anime.title_japanese);
  const overview = synopsis(anime.synopsis);
  const startDate = day(anime.aired?.from);
  const url = text(anime.url);
  const score = positive(anime.score);
  const address = imageUrl(anime);
  const poster: ProviderImage | null = address ? { url: address, width: null, height: null, language: null } : null;
  const video = text(anime.trailer?.youtube_id);
  return {
    provider: 'jikan',
    externalId: id,
    url,
    format: anime.type?.toUpperCase() ?? null,
    kind: 'anime',
    episodesCount: positive(anime.episodes),
    startDate,
    endDate: day(anime.aired?.to),
    status: text(anime.status),
    titles: {
      preferred: english ?? romaji ?? native ?? '',
      romaji,
      english,
      native,
      synonyms: (anime.title_synonyms ?? []).flatMap((item) => text(item) ?? []),
    },
    overview,
    tagline: null,
    genres: names(anime.genres, anime.themes, anime.demographics),
    studios: names(anime.studios),
    countries: [],
    ageRating: text(anime.rating),
    runtimeMinutes: minutes(anime.duration),
    ratings:
      score === null
        ? []
        : [{ source: 'MyAnimeList', value: score, scale: 10, votes: anime.scored_by ?? null, url }],
    images: { poster, backdrop: null, logo: null },
    credits: (anime.producers ?? []).flatMap((person, order) => {
      const name = text(person.name);
      return name && person.mal_id
        ? [{ externalId: String(person.mal_id), name, role: 'PRODUCER' as const, character: null, imageUrl: null, order }]
        : [];
    }),
    seasons: list.length ? [{ number: 1, title: null, overview: null, imageUrl: null, episodes: list }] : [],
    relations: relations(anime),
    nextEpisode: null,
    attribution,
    complete: overview !== null || (startDate !== null && poster !== null),
    trailers: video
      ? [
          {
            site: 'YouTube',
            id: video,
            url: text(anime.trailer?.url),
            thumbnail: text(anime.trailer?.images?.maximum_image_url),
          },
        ]
      : [],
    externalIds: { mal: id },
  };
}

export const jikanAdapter: ProviderAdapter = {
  id: 'jikan',
  name: 'Jikan',
  kinds: ['anime'],
  hosts: ['api.jikan.moe'],
  imageHosts: [IMAGE_HOST],
  attribution,

  async search(http, query) {
    const title = query.title.trim();
    if (!title) return [];
    const { data } = await http.request<Page<JikanAnime[]>>({
      url: `${BASE}/anime?q=${encodeURIComponent(title)}&limit=10&sfw=true`,
      cacheKey: `search:${title.normalize('NFC').toLowerCase().replace(/\s+/g, ' ')}`,
      ttlMs: TTL_MS,
    });
    if (!Array.isArray(data?.data)) throw new ProviderError('bad_response', 'jikan');
    return data.data.flatMap((anime) => candidate(anime) ?? []);
  },

  async fetch(http, externalId, options) {
    if (!/^\d{1,8}$/.test(externalId)) throw new ProviderError('not_found', 'jikan');
    const { data } = await http.request<Page<JikanAnime>>({
      url: `${BASE}/anime/${externalId}/full`,
      cacheKey: `anime:${externalId}`,
      ttlMs: TTL_MS,
    });
    const anime = data?.data;
    if (!anime?.mal_id) throw new ProviderError('bad_response', 'jikan');
    return entry(anime, options?.full ? await episodes(http, externalId) : []);
  },
};
