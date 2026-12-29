/** Traduz as respostas do TVmaze (em inglês) para o que o catálogo guarda. */
import type { RemoteCredit, RemoteSeason, RemoteWork } from '../tmdb/details';
import type { Candidate } from '../tmdb/match';
import { imagePath, plainText, type Show } from './client';

const MAX_CAST = 15;

/** Gêneros do TVmaze com os nomes já usados no catálogo em português. */
const GENRES: Record<string, string> = {
  Action: 'Ação',
  Adult: 'Adulto',
  Adventure: 'Aventura',
  Anime: 'Anime',
  Children: 'Infantil',
  Comedy: 'Comédia',
  Crime: 'Crime',
  DIY: 'Faça você mesmo',
  Drama: 'Drama',
  Espionage: 'Espionagem',
  Family: 'Família',
  Fantasy: 'Fantasia',
  Food: 'Culinária',
  History: 'História',
  Horror: 'Terror',
  Legal: 'Jurídico',
  Medical: 'Médico',
  Music: 'Música',
  Mystery: 'Mistério',
  Nature: 'Natureza',
  Romance: 'Romance',
  'Science-Fiction': 'Ficção científica',
  Sports: 'Esportes',
  Supernatural: 'Sobrenatural',
  Thriller: 'Suspense',
  Travel: 'Viagem',
  War: 'Guerra',
  Western: 'Faroeste',
};

const text = (value: string | null | undefined) => value?.trim() || null;
const day = (value: string | null | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);

/** "Episode 3" não é um título: só diz o número. */
const named = (value: string | undefined) =>
  value && !/^(epis[oó]dio|episode)\s+\d+$/i.test(value.trim()) ? text(value) : null;

const sourceUrl = (show: Show) =>
  show.url?.startsWith('https://www.tvmaze.com/') ? show.url : `https://www.tvmaze.com/shows/${show.id}`;

export interface TvmazeCandidate extends Candidate {
  overview: string | null;
  posterPath: string | null;
  network: string | null;
  language: string | null;
  url: string;
}

export function candidate(show: Show): TvmazeCandidate {
  const premiered = day(show.premiered);
  return {
    id: show.id,
    title: text(show.name) ?? '',
    originalTitle: null,
    year: premiered ? Number(premiered.slice(0, 4)) : null,
    overview: plainText(show.summary),
    posterPath: imagePath(show.image?.medium),
    network: text(show.network?.name) ?? text(show.webChannel?.name),
    language: text(show.language),
    url: sourceUrl(show),
  };
}

function credits(show: Show): RemoteCredit[] {
  const credit = (
    person: { id?: number; name?: string; image?: { medium?: string } | null } | undefined,
    role: RemoteCredit['role'],
    character: string | null,
  ): RemoteCredit[] => {
    const name = text(person?.name);
    return name && person?.id
      ? [{ id: person.id, name, character, role, profilePath: imagePath(person.image?.medium) }]
      : [];
  };
  const cast = (show._embedded?.cast ?? []).flatMap((entry) =>
    credit(entry.person, 'ACTOR', text(entry.character?.name)),
  );
  const creators = (show._embedded?.crew ?? [])
    .filter((entry) => entry.type === 'Creator')
    .flatMap((entry) => credit(entry.person, 'WRITER', null));
  // Quem dubla vários personagens aparece uma vez, com o primeiro (o mais frequente).
  const unique = (list: RemoteCredit[]) => {
    const seen = new Map<number, RemoteCredit>();
    for (const entry of list) if (!seen.has(entry.id)) seen.set(entry.id, entry);
    return [...seen.values()];
  };
  return [...unique(cast).slice(0, MAX_CAST), ...unique(creators)];
}

export function toWork(show: Show): { work: RemoteWork; seasons: Map<number, RemoteSeason> } {
  const premiered = day(show.premiered);
  const name = text(show.name);
  const genres = [
    ...(show.type === 'Animation' ? ['Animação'] : []),
    ...(show.genres ?? []).flatMap((genre) => GENRES[genre] ?? []),
  ];
  const background = (show._embedded?.images ?? [])
    .filter((image) => image.type === 'background')
    .sort((a, b) => Number(b.main === true) - Number(a.main === true))
    .map((image) => imagePath(image.resolutions?.original?.url))
    .find(Boolean);

  const seasons = new Map<number, RemoteSeason>();
  const seasonPosters = new Map<number, string>();
  const season = (number: number) => {
    let found = seasons.get(number);
    if (!found) {
      found = { title: null, overview: null, posterPath: null, episodes: new Map() };
      seasons.set(number, found);
    }
    return found;
  };
  for (const entry of show._embedded?.seasons ?? []) {
    if (typeof entry.number !== 'number') continue;
    const poster = imagePath(entry.image?.original);
    Object.assign(season(entry.number), {
      title: text(entry.name),
      overview: plainText(entry.summary),
      posterPath: poster,
    });
    if (poster) seasonPosters.set(entry.number, poster);
  }
  for (const episode of show._embedded?.episodes ?? []) {
    // Especiais não têm número dentro da temporada.
    if (typeof episode.season !== 'number' || typeof episode.number !== 'number') continue;
    season(episode.season).episodes.set(episode.number, {
      title: named(episode.name),
      overview: plainText(episode.summary),
      airDate: day(episode.airdate),
      stillPath: imagePath(episode.image?.original),
    });
  }

  return {
    seasons,
    work: {
      fields: {
        title: name,
        originalTitle: name,
        year: premiered ? Number(premiered.slice(0, 4)) : null,
        overview: plainText(show.summary),
        contentRating: null,
        genres,
        firstAirDate: premiered,
      },
      rating: typeof show.rating?.average === 'number' ? { average: show.rating.average, votes: null } : null,
      url: sourceUrl(show),
      posterPath: imagePath(show.image?.original),
      backdropPath: background ?? null,
      cast: credits(show),
      seasonPosters,
    },
  };
}
