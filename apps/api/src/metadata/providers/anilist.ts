/** Adaptador AniList (GraphQL). Cada obra vira uma entrada com os episódios em `seasons[0]`. */
import type { ProviderHttp } from '../http';
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderAttribution,
  type ProviderCandidate,
  type ProviderCredit,
  type ProviderEntry,
  type ProviderEpisode,
  type ProviderImage,
  type ProviderRelation,
  type ProviderSearchQuery,
} from '../types';

const ENDPOINT = 'https://graphql.anilist.co';
const TTL_MS = 24 * 60 * 60_000;
const IMAGE_HOSTS = ['s4.anilist.co', 'img1.ak.crunchyroll.com'] as const;

const ATTRIBUTION: ProviderAttribution = {
  provider: 'anilist',
  name: 'AniList',
  url: 'https://anilist.co',
  license: 'Termos de uso da API do AniList (uso não comercial)',
  licenseUrl: 'https://docs.anilist.co/guide/terms-of-use',
  text: 'Dados e imagens: AniList',
};

const searchDocument = (movie: boolean) => `query($search: String) {
  Page(page: 1, perPage: 10) {
    media(search: $search, type: ANIME, sort: SEARCH_MATCH${movie ? ', format: MOVIE' : ''}) {
      id format episodes seasonYear startDate { year month day } averageScore popularity
      title { romaji english native } synonyms description(asHtml: false)
      coverImage { large extraLarge } siteUrl
    }
  }
}`;

const MEDIA_DOCUMENT = `query($id: Int) {
  Media(id: $id, type: ANIME) {
    id idMal format episodes duration status season seasonYear siteUrl
    startDate { year month day } endDate { year month day }
    title { romaji english native } synonyms
    description(asHtml: false) averageScore meanScore popularity favourites genres isAdult source
    trailer { id site thumbnail } coverImage { extraLarge large } bannerImage
    studios { nodes { id name isAnimationStudio } }
    nextAiringEpisode { episode airingAt }
    streamingEpisodes { title thumbnail url site }
    relations { edges { relationType node {
      id type format episodes seasonYear startDate { year month day } title { romaji english native } siteUrl
    } } }
    staff(perPage: 25, sort: [RELEVANCE, ID]) { edges { role node { id name { full } image { large } } } }
    characters(perPage: 8, sort: ROLE, role: MAIN) { edges {
      node { id name { full } }
      voiceActors(language: JAPANESE) { id name { full } image { large } }
    } }
  }
}`;

type Text = string | null | undefined;
interface FuzzyDate {
  year?: number | null;
  month?: number | null;
  day?: number | null;
}
interface Title {
  romaji?: Text;
  english?: Text;
  native?: Text;
}
interface Person {
  id?: number;
  name?: { full?: Text } | null;
  image?: { large?: Text } | null;
}
interface MediaBase {
  id?: number;
  format?: Text;
  episodes?: number | null;
  seasonYear?: number | null;
  startDate?: FuzzyDate | null;
  title?: Title | null;
  siteUrl?: Text;
}
interface Media extends MediaBase {
  idMal?: number | null;
  duration?: number | null;
  status?: Text;
  endDate?: FuzzyDate | null;
  synonyms?: Text[] | null;
  description?: Text;
  averageScore?: number | null;
  genres?: Text[] | null;
  isAdult?: boolean | null;
  trailer?: { id?: Text; site?: Text; thumbnail?: Text } | null;
  coverImage?: { extraLarge?: Text; large?: Text } | null;
  bannerImage?: Text;
  studios?: { nodes?: ({ name?: Text } | null)[] | null } | null;
  nextAiringEpisode?: { episode?: number | null; airingAt?: number | null } | null;
  streamingEpisodes?: ({ title?: Text; thumbnail?: Text } | null)[] | null;
  relations?: { edges?: ({ relationType?: Text; node?: (MediaBase & { type?: Text }) | null } | null)[] | null } | null;
  staff?: { edges?: ({ role?: Text; node?: Person | null } | null)[] | null } | null;
  characters?: {
    edges?: ({ node?: Person | null; voiceActors?: (Person | null)[] | null } | null)[] | null;
  } | null;
}
interface GraphQl<T> {
  data?: T | null;
  errors?: unknown;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

/** Texto simples: sem HTML, entidades, "Advertising:" nem marcação básica de markdown. */
export function cleanText(value: Text): string | null {
  if (typeof value !== 'string') return null;
  const text = value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
      if (entity[0] !== '#') return ENTITIES[entity.toLowerCase()] ?? match;
      const code = entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/\bAdvertising:/gi, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/~!|!~|\*\*|__/g, '')
    .replace(/(^|\s)\*(?=\S)([^*]+?)\*/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

const text = (value: Text): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const texts = (values: Text[] | null | undefined): string[] =>
  (values ?? []).map(text).filter((value): value is string => value !== null);
const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;

function httpsUrl(value: Text, hosts?: readonly string[]): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.replace(/\s/g, ''));
    return url.protocol === 'https:' && (!hosts || hosts.includes(url.hostname)) ? url.href : null;
  } catch {
    return null;
  }
}

const image = (value: Text): ProviderImage | null => {
  const url = httpsUrl(value, IMAGE_HOSTS);
  return url ? { url, width: null, height: null, language: null } : null;
};

/** Mês ou dia que o AniList não informa viram 01. */
function isoDate(date: FuzzyDate | null | undefined): string | null {
  if (!date?.year) return null;
  const two = (part: number | null | undefined) => String(part || 1).padStart(2, '0');
  return `${date.year}-${two(date.month)}-${two(date.day)}`;
}

const preferredTitle = (title: Title | null | undefined) =>
  text(title?.english) ?? text(title?.romaji) ?? text(title?.native);

const pageUrl = (id: number) => `https://anilist.co/anime/${id}`;

async function graphql<T>(http: ProviderHttp, query: string, variables: object, cacheKey: string): Promise<T> {
  const send = (fresh: boolean) =>
    http.request<GraphQl<T> | null>({
      url: ENDPOINT,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      cacheKey,
      ttlMs: TTL_MS,
      fresh,
    });
  let response = await send(false);
  // O cliente grava qualquer JSON 2xx: um erro guardado no cache não pode valer por 24 h.
  if (response.fromCache && !response.stale && (response.data?.errors || !response.data?.data)) {
    response = await send(true);
  }
  const body = response.data;
  if (!body || body.errors || !body.data) throw new ProviderError('bad_response', 'anilist');
  return body.data;
}

async function search(http: ProviderHttp, query: ProviderSearchQuery): Promise<ProviderCandidate[]> {
  const title = query.title.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title || query.kind === 'series') return [];
  const data = await graphql<{ Page?: { media?: (Media | null)[] | null } | null }>(
    http,
    searchDocument(query.kind === 'movie'),
    { search: title },
    `search:${title.normalize('NFKC').toLowerCase()}:${query.kind}`,
  );
  if (!Array.isArray(data.Page?.media)) throw new ProviderError('bad_response', 'anilist');

  return data.Page.media.flatMap((media) => {
    const id = count(media?.id);
    const name = preferredTitle(media?.title);
    if (!media || !id || !name) return [];
    return [
      {
        provider: 'anilist' as const,
        externalId: String(id),
        title: name,
        originalTitle: text(media.title?.native) ?? text(media.title?.romaji),
        year: media.startDate?.year ?? media.seasonYear ?? null,
        overview: cleanText(media.description),
        format: text(media.format)?.toUpperCase() ?? null,
        imageUrl: httpsUrl(media.coverImage?.large, IMAGE_HOSTS),
        url: httpsUrl(media.siteUrl) ?? pageUrl(id),
        startDate: isoDate(media.startDate),
      },
    ];
  });
}

/**
 * Só entram itens cujo título começa com "Episode N": sem número não há como saber o episódio.
 * Quando a lista inteira usa numeração corrida da franquia (ex.: 26–37 numa obra de 12),
 * ela é convertida para 1–N e o número original fica em `absoluteNumber`.
 * Se algum número passa do total da obra e não é esse caso, a lista é de outra entrada (o AniList
 * repete a da 1ª temporada nas continuações) e é descartada inteira.
 */
function episodes(media: Media): ProviderEpisode[] {
  const byNumber = new Map<number, ProviderEpisode>();
  for (const item of media.streamingEpisodes ?? []) {
    const match = /^\s*episode\s+(\d{1,5})(?![\d.]\d|\d)\s*(?:[-–—:.]\s*)?(.*)$/i.exec(item?.title ?? '');
    const number = Number(match?.[1]);
    if (!match || !number || byNumber.has(number)) continue;
    byNumber.set(number, {
      seasonNumber: 1,
      episodeNumber: number,
      absoluteNumber: null,
      title: text(match[2]),
      originalTitle: null,
      overview: null,
      airDate: null,
      runtimeMinutes: count(media.duration),
      rating: null,
      imageUrl: httpsUrl(item?.thumbnail, IMAGE_HOSTS),
      filler: null,
      recap: null,
      special: null,
    });
  }
  const list = [...byNumber.values()].sort((a, b) => a.episodeNumber - b.episodeNumber);
  const total = count(media.episodes);
  const first = list[0]?.episodeNumber ?? 0;
  const absolute =
    total !== null && first > total && list.length === total && list.at(-1)!.episodeNumber === first + total - 1;
  if (absolute) {
    return list.map((item, index) => ({ ...item, episodeNumber: index + 1, absoluteNumber: item.episodeNumber }));
  }
  return total !== null && list.some((item) => item.episodeNumber > total) ? [] : list;
}

/** Cargos de dublagem em outros idiomas, direção de arte/som etc. ficam de fora. */
function staffRole(role: string): ProviderCredit['role'] | null {
  if (/\((?:[^)]*\b)?(english|french|german|spanish|portuguese|italian|korean|chinese)\b/i.test(role)) return null;
  const base = role.replace(/\s*\(.*$/, '').trim();
  if (/^((chief|series) )?director$/i.test(base)) return 'DIRECTOR';
  if (/^(series composition|script|screenplay|writer)$/i.test(base)) return 'WRITER';
  if (/^((chief|executive|animation) )?producer$/i.test(base)) return 'PRODUCER';
  if (/^(original creator|original story|creator)$/i.test(base)) return 'CREATOR';
  return null;
}

function credits(media: Media): ProviderCredit[] {
  const list: ProviderCredit[] = [];
  const seen = new Set<string>();
  const add = (person: Person | null | undefined, role: ProviderCredit['role'], character: string | null) => {
    const id = count(person?.id);
    const name = text(person?.name?.full);
    if (!id || !name) return;
    const key = JSON.stringify([role, name, character]);
    if (seen.has(key)) return;
    seen.add(key);
    const imageUrl = httpsUrl(person?.image?.large, IMAGE_HOSTS);
    list.push({ externalId: String(id), name, role, character, imageUrl, order: list.length });
  };

  for (const edge of media.staff?.edges ?? []) {
    const role = staffRole(edge?.role ?? '');
    if (role) add(edge?.node, role, null);
  }
  for (const edge of media.characters?.edges ?? []) {
    for (const actor of edge?.voiceActors ?? []) add(actor, 'ACTOR', text(edge?.node?.name?.full));
  }
  return list;
}

const RELATIONS = new Set(['PREQUEL', 'SEQUEL', 'SIDE_STORY', 'ALTERNATIVE', 'SPIN_OFF']);

function relations(media: Media): ProviderRelation[] {
  return (media.relations?.edges ?? []).flatMap((edge) => {
    const node = edge?.node;
    const id = count(node?.id);
    if (!node || !id || node.type !== 'ANIME') return [];
    const type = edge?.relationType ?? '';
    return [
      {
        relation: (RELATIONS.has(type) ? type : 'OTHER') as ProviderRelation['relation'],
        externalId: String(id),
        format: text(node.format)?.toUpperCase() ?? null,
        title: text(node.title?.romaji) ?? text(node.title?.english) ?? text(node.title?.native),
        startDate: isoDate(node.startDate),
        episodesCount: count(node.episodes),
      },
    ];
  });
}

function trailers(media: Media): NonNullable<ProviderEntry['trailers']> {
  const site = text(media.trailer?.site);
  const id = text(media.trailer?.id);
  if (!site || !id || !/^[\w-]{1,64}$/.test(id)) return [];
  const url = site === 'youtube' ? `https://www.youtube.com/watch?v=${id}` : null;
  return [{ site, id, url, thumbnail: httpsUrl(media.trailer?.thumbnail) }];
}

function toEntry(media: Media, id: number): ProviderEntry {
  const preferred = preferredTitle(media.title);
  if (!preferred) throw new ProviderError('bad_response', 'anilist');
  const format = text(media.format)?.toUpperCase() ?? null;
  const overview = cleanText(media.description);
  const startDate = isoDate(media.startDate);
  const poster = image(media.coverImage?.extraLarge) ?? image(media.coverImage?.large);
  const backdrop = image(media.bannerImage);
  const next = media.nextAiringEpisode;
  const nextNumber = count(next?.episode);
  const mal = count(media.idMal);

  return {
    provider: 'anilist',
    externalId: String(id),
    url: httpsUrl(media.siteUrl) ?? pageUrl(id),
    format,
    kind: format === 'MOVIE' ? 'movie' : 'anime',
    episodesCount: count(media.episodes),
    startDate,
    endDate: isoDate(media.endDate),
    status: text(media.status),
    titles: {
      preferred,
      romaji: text(media.title?.romaji),
      english: text(media.title?.english),
      native: text(media.title?.native),
      synonyms: texts(media.synonyms),
    },
    overview,
    tagline: null,
    genres: texts(media.genres),
    studios: texts(media.studios?.nodes?.map((studio) => studio?.name)),
    countries: [],
    ageRating: media.isAdult ? '18+' : null,
    runtimeMinutes: count(media.duration),
    ratings:
      typeof media.averageScore === 'number'
        ? [{ source: 'AniList', value: media.averageScore / 10, scale: 10, votes: null, url: pageUrl(id) }]
        : [],
    images: { poster, backdrop, logo: null },
    credits: credits(media),
    seasons: [{ number: 1, title: null, overview: null, imageUrl: backdrop?.url ?? null, episodes: episodes(media) }],
    relations: relations(media),
    nextEpisode: nextNumber
      ? { number: nextNumber, airDate: next?.airingAt ? new Date(next.airingAt * 1000).toISOString() : null }
      : null,
    attribution: ATTRIBUTION,
    complete: Boolean(overview || (startDate && poster)),
    trailers: trailers(media),
    externalIds: mal ? { mal: String(mal) } : {},
  };
}

export const anilistAdapter: ProviderAdapter = {
  id: 'anilist',
  name: 'AniList',
  kinds: ['anime'],
  hosts: ['graphql.anilist.co'],
  imageHosts: IMAGE_HOSTS,
  attribution: ATTRIBUTION,
  search,
  async fetch(http, externalId) {
    if (!/^\d{1,10}$/.test(externalId)) throw new ProviderError('not_found', 'anilist');
    const id = Number(externalId);
    const data = await graphql<{ Media?: Media | null }>(http, MEDIA_DOCUMENT, { id }, `media:${id}`);
    if (!data.Media) throw new ProviderError('not_found', 'anilist');
    return toEntry(data.Media, id);
  },
};
