/** Traduz as respostas do TMDB (pt-BR, com reserva em inglês) para o que o catálogo guarda. */
import { TMDB_LANGUAGE, type CommunityRating, type TmdbMediaKind } from '@nexora/shared';
import { TmdbError, type MovieDetails, type SearchPage, type TmdbClient, type TvDetails } from './client';
import type { Fields } from './fields';
import { pickMatch, type Candidate, type Match } from './match';

export const FALLBACK_LANGUAGE = 'en-US';
const MAX_PAGES = 3;
const MAX_CAST = 15;

export const kindOf = (type: string): TmdbMediaKind => (type === 'SERIES' ? 'tv' : 'movie');

const text = (value: string | null | undefined) => value?.trim() || null;
const day = (value: string | null | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
const yearOf = (value: string | null | undefined) => (day(value) ? Number(value!.slice(0, 4)) : null);

export function toCandidate(result: NonNullable<SearchPage['results']>[number]): Candidate & {
  overview: string | null;
  posterPath: string | null;
} {
  return {
    id: result.id,
    title: text(result.title ?? result.name) ?? '',
    originalTitle: text(result.original_title ?? result.original_name),
    year: yearOf(result.release_date ?? result.first_air_date),
    overview: text(result.overview),
    posterPath: result.poster_path ?? null,
  };
}

/** Busca em pt-BR e, sem resultado exato, em inglês. */
export async function findMatch(
  client: TmdbClient,
  kind: TmdbMediaKind,
  title: string,
  year: number | null,
): Promise<Match> {
  for (const language of [TMDB_LANGUAGE, FALLBACK_LANGUAGE]) {
    const candidates: Candidate[] = [];
    let pages = 1;
    for (let page = 1; page <= Math.min(pages, MAX_PAGES); page += 1) {
      const response = await client.search(kind, title, { year, language, page });
      candidates.push(...(response.results ?? []).map(toCandidate));
      pages = response.total_pages ?? 1;
    }
    const match = pickMatch(candidates, { title, year }, pages <= MAX_PAGES);
    if (match.status !== 'NOT_FOUND') return match;
  }
  return { status: 'NOT_FOUND' };
}

export interface RemoteCredit {
  id: number;
  name: string;
  character: string | null;
  role: 'ACTOR' | 'DIRECTOR' | 'WRITER';
  profilePath: string | null;
}

export interface RemoteWork {
  fields: Fields;
  rating: CommunityRating | null;
  posterPath: string | null;
  backdropPath: string | null;
  cast: RemoteCredit[];
  seasonPosters: Map<number, string>;
  /** Página de origem, quando a licença pede o link (TVmaze). */
  url?: string;
}

const rating = (details: { vote_average?: number; vote_count?: number }): CommunityRating | null =>
  details.vote_count && typeof details.vote_average === 'number'
    ? { average: Math.round(details.vote_average * 10) / 10, votes: details.vote_count }
    : null;

const genres = (details: { genres?: { name?: string }[] }) =>
  (details.genres ?? []).flatMap((genre) => text(genre.name)?.slice(0, 60) ?? []);

const credit = (
  person: { id: number; name?: string; profile_path?: string | null },
  role: RemoteCredit['role'],
  character: string | null = null,
): RemoteCredit[] =>
  text(person.name)
    ? [{ id: person.id, name: text(person.name)!, character, role, profilePath: person.profile_path ?? null }]
    : [];

const unique = (credits: RemoteCredit[]) => [...new Map(credits.map((c) => [`${c.role}:${c.id}`, c])).values()];

function movie(details: MovieDetails, fallback: MovieDetails | null): RemoteWork {
  const cast = [...(details.credits?.cast ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const brazil = details.release_dates?.results?.find((entry) => entry.iso_3166_1 === 'BR');
  return {
    fields: {
      title: text(details.title),
      originalTitle: text(details.original_title),
      year: yearOf(details.release_date),
      overview: text(details.overview) ?? text(fallback?.overview),
      contentRating: brazil?.release_dates?.map((r) => text(r.certification)).find(Boolean) ?? null,
      genres: genres(details),
      releaseDate: day(details.release_date),
      tagline: text(details.tagline) ?? text(fallback?.tagline),
    },
    rating: rating(details),
    posterPath: details.poster_path ?? null,
    backdropPath: details.backdrop_path ?? null,
    cast: unique([
      ...cast.slice(0, MAX_CAST).flatMap((p) => credit(p, 'ACTOR', text(p.character))),
      ...(details.credits?.crew ?? []).filter((p) => p.job === 'Director').flatMap((p) => credit(p, 'DIRECTOR')),
    ]),
    seasonPosters: new Map(),
  };
}

function tv(details: TvDetails, fallback: TvDetails | null): RemoteWork {
  const cast = [...(details.aggregate_credits?.cast ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return {
    fields: {
      title: text(details.name),
      originalTitle: text(details.original_name),
      year: yearOf(details.first_air_date),
      overview: text(details.overview) ?? text(fallback?.overview),
      contentRating: text(details.content_ratings?.results?.find((r) => r.iso_3166_1 === 'BR')?.rating),
      genres: genres(details),
      firstAirDate: day(details.first_air_date),
    },
    rating: rating(details),
    posterPath: details.poster_path ?? null,
    backdropPath: details.backdrop_path ?? null,
    cast: unique([
      ...cast.slice(0, MAX_CAST).flatMap((p) => credit(p, 'ACTOR', text(p.roles?.[0]?.character))),
      ...(details.created_by ?? []).flatMap((p) => credit(p, 'WRITER')),
    ]),
    seasonPosters: new Map(
      (details.seasons ?? []).flatMap((s) =>
        typeof s.season_number === 'number' && s.poster_path ? [[s.season_number, s.poster_path] as const] : [],
      ),
    ),
  };
}

export async function fetchWork(client: TmdbClient, kind: TmdbMediaKind, id: number): Promise<RemoteWork> {
  if (kind === 'movie') {
    const details = await client.movie(id, TMDB_LANGUAGE);
    const incomplete = !text(details.overview) || !text(details.tagline);
    return movie(details, incomplete ? await client.movie(id, FALLBACK_LANGUAGE) : null);
  }
  const details = await client.tv(id, TMDB_LANGUAGE);
  return tv(details, text(details.overview) ? null : await client.tv(id, FALLBACK_LANGUAGE));
}

export interface RemoteEpisode {
  title: string | null;
  overview: string | null;
  airDate: string | null;
  stillPath: string | null;
}

export interface RemoteSeason {
  title: string | null;
  overview: string | null;
  posterPath: string | null;
  episodes: Map<number, RemoteEpisode>;
}

/** "Episódio 3" não é um título: só diz o número. */
const named = (value: string | undefined) =>
  value && !/^(epis[oó]dio|episode)\s+\d+$/i.test(value.trim()) ? text(value) : null;

const missing = (error: unknown) => {
  if (error instanceof TmdbError && error.kind === 'not_found') return null;
  throw error;
};

export async function fetchSeason(client: TmdbClient, id: number, season: number): Promise<RemoteSeason | null> {
  const details = await client.season(id, season, TMDB_LANGUAGE).catch(missing);
  if (!details) return null;
  const incomplete =
    !text(details.overview) || (details.episodes ?? []).some((e) => !named(e.name) || !text(e.overview));
  const fallback = incomplete ? await client.season(id, season, FALLBACK_LANGUAGE).catch(missing) : null;
  const other = new Map((fallback?.episodes ?? []).map((e) => [e.episode_number, e]));
  return {
    title: text(details.name) ?? text(fallback?.name),
    overview: text(details.overview) ?? text(fallback?.overview),
    posterPath: details.poster_path ?? null,
    episodes: new Map(
      (details.episodes ?? []).flatMap((episode) => {
        if (typeof episode.episode_number !== 'number') return [];
        const english = other.get(episode.episode_number);
        const value: RemoteEpisode = {
          title: named(episode.name) ?? named(english?.name),
          overview: text(episode.overview) ?? text(english?.overview),
          airDate: day(episode.air_date),
          stillPath: episode.still_path ?? null,
        };
        return [[episode.episode_number, value] as const];
      }),
    ),
  };
}
