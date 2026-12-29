import { tmdbCredentialType } from '@nexora/config';
import type { TmdbMediaKind } from '@nexora/shared';

const API_URL = 'https://api.themoviedb.org/3';
const IMAGE_URL = 'https://image.tmdb.org/t/p';

const TIMEOUT_MS = 10_000;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ATTEMPTS = 3;
const MAX_WAIT_MS = 10_000;

export type ImageSize = 'w185' | 'w300' | 'w342' | 'w500' | 'w1280';

/** Só o nome de arquivo que o TMDB devolve: nada de URL, subpasta ou "..". */
export const IMAGE_PATH = /^\/[A-Za-z0-9_-]{1,100}\.jpg$/;

export type TmdbFailure = 'auth' | 'rate' | 'not_found' | 'unavailable';

const MESSAGES: Record<TmdbFailure, string> = {
  auth: 'O TMDB recusou a credencial.',
  rate: 'O TMDB limitou as requisições. Tente novamente em alguns minutos.',
  not_found: 'O registro não existe no TMDB.',
  unavailable: 'Não foi possível falar com o TMDB.',
};

/** Mensagens fixas: URL, cabeçalhos e corpo da resposta nunca saem daqui. */
export class TmdbError extends Error {
  constructor(readonly kind: TmdbFailure) {
    super(MESSAGES[kind]);
    this.name = 'TmdbError';
  }
}

export interface TmdbClientOptions {
  /** Origem de um simulador local, só em testes (validada na configuração). */
  testUrl?: string | null;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Espaço mínimo entre requisições, compartilhado pelo processo. */
  minIntervalMs?: number;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let nextSlot = 0;

async function body(response: Response, limit: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new TmdbError('unavailable');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export class TmdbClient {
  private readonly type: 'token' | 'key';

  constructor(
    private readonly credential: string,
    private readonly options: TmdbClientOptions = {},
  ) {
    const type = tmdbCredentialType(credential);
    if (!type) throw new TmdbError('auth');
    this.type = type;
  }

  private async slot(): Promise<void> {
    const interval = this.options.minIntervalMs ?? 100;
    const now = Date.now();
    const at = Math.max(now, nextSlot);
    nextSlot = at + interval;
    if (at > now) await pause(at - now);
  }

  private async request<T>(url: URL, headers: Record<string, string>, read: (response: Response) => Promise<T>) {
    const send = this.options.fetch ?? fetch;
    const sleep = this.options.sleep ?? pause;
    for (let attempt = 1; ; attempt += 1) {
      await this.slot();
      let response: Response;
      try {
        response = await send(url, { headers, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (response.ok) return await read(response);
      } catch (error) {
        if (error instanceof TmdbError) throw error;
        if (attempt >= 2) throw new TmdbError('unavailable');
        await sleep(500);
        continue;
      }
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 401 || response.status === 403) throw new TmdbError('auth');
      if (response.status === 404) throw new TmdbError('not_found');
      const limited = response.status === 429;
      if (attempt >= (limited ? ATTEMPTS : 2)) throw new TmdbError(limited ? 'rate' : 'unavailable');
      const retryAfter = Number(response.headers.get('retry-after'));
      await sleep(Math.min(MAX_WAIT_MS, retryAfter > 0 ? retryAfter * 1000 : attempt * 500));
    }
  }

  private async json<T>(path: string, query: Record<string, string> = {}): Promise<T> {
    const url = new URL(`${this.options.testUrl ? `${this.options.testUrl}/3` : API_URL}${path}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    const headers: Record<string, string> = { accept: 'application/json' };
    if (this.type === 'token') headers.authorization = `Bearer ${this.credential}`;
    else url.searchParams.set('api_key', this.credential);
    return this.request(url, headers, async (response) => {
      const text = (await body(response, MAX_JSON_BYTES)).toString('utf8');
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new TmdbError('unavailable');
      }
    });
  }

  /** Confere a credencial sem enviar nada do acervo. */
  async check(): Promise<void> {
    await this.json('/authentication');
  }

  search(
    kind: TmdbMediaKind,
    query: string,
    { year, language, page }: { year: number | null; language: string; page: number },
  ): Promise<SearchPage> {
    return this.json(`/search/${kind}`, {
      query,
      language,
      page: String(page),
      include_adult: 'false',
      ...(year === null ? {} : { [kind === 'movie' ? 'primary_release_year' : 'first_air_date_year']: String(year) }),
    });
  }

  movie(id: number, language: string): Promise<MovieDetails> {
    return this.json(`/movie/${id}`, { language, append_to_response: 'credits,release_dates' });
  }

  tv(id: number, language: string): Promise<TvDetails> {
    return this.json(`/tv/${id}`, { language, append_to_response: 'aggregate_credits,content_ratings' });
  }

  season(id: number, season: number, language: string): Promise<SeasonDetails> {
    return this.json(`/tv/${id}/season/${season}`, { language });
  }

  /** Imagem do host fixo do TMDB, sem credencial. */
  async image(size: ImageSize, path: string): Promise<Buffer> {
    if (!IMAGE_PATH.test(path)) throw new TmdbError('not_found');
    const base = this.options.testUrl ? `${this.options.testUrl}/t/p` : IMAGE_URL;
    return this.request(new URL(`${base}/${size}${path}`), { accept: 'image/jpeg' }, async (response) => {
      const data = await body(response, MAX_IMAGE_BYTES);
      if (data[0] !== 0xff || data[1] !== 0xd8) throw new TmdbError('unavailable');
      return data;
    });
  }
}

// Só os campos usados; tudo é tratado como opcional.
export interface SearchPage {
  results?: {
    id: number;
    title?: string;
    name?: string;
    original_title?: string;
    original_name?: string;
    release_date?: string;
    first_air_date?: string;
    overview?: string;
    poster_path?: string | null;
  }[];
  total_pages?: number;
}

interface Person {
  id: number;
  name?: string;
  profile_path?: string | null;
}

interface Details {
  id: number;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genres?: { name?: string }[];
  vote_average?: number;
  vote_count?: number;
}

export interface MovieDetails extends Details {
  title?: string;
  original_title?: string;
  release_date?: string;
  tagline?: string;
  runtime?: number | null;
  credits?: { cast?: (Person & { character?: string; order?: number })[]; crew?: (Person & { job?: string })[] };
  release_dates?: { results?: { iso_3166_1?: string; release_dates?: { certification?: string }[] }[] };
}

export interface TvDetails extends Details {
  name?: string;
  original_name?: string;
  first_air_date?: string;
  status?: string;
  created_by?: Person[];
  aggregate_credits?: { cast?: (Person & { roles?: { character?: string }[]; order?: number })[] };
  content_ratings?: { results?: { iso_3166_1?: string; rating?: string }[] };
  seasons?: { season_number?: number; poster_path?: string | null }[];
}

export interface SeasonDetails {
  name?: string;
  overview?: string;
  poster_path?: string | null;
  episodes?: {
    episode_number?: number;
    name?: string;
    overview?: string;
    air_date?: string | null;
    still_path?: string | null;
  }[];
}
