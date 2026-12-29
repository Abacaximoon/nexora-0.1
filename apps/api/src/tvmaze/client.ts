/**
 * Cliente da API pública do TVmaze (sem cadastro nem chave). Só saem o título procurado e
 * identificadores, sempre para as duas origens fixas abaixo.
 */

const API_URL = 'https://api.tvmaze.com';
const IMAGE_URL = 'https://static.tvmaze.com/uploads/images';
/** Recomendado pela documentação; não identifica a instalação nem o usuário. */
const USER_AGENT = 'Nexora (self-hosted media server)';

const TIMEOUT_MS = 10_000;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ATTEMPTS_WHEN_LIMITED = 4;
const MAX_WAIT_MS = 15_000;
/** O limite público é de pelo menos 20 chamadas a cada 10 s por IP. */
const API_INTERVAL_MS = 550;
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_ENTRIES = 50;

const EMBEDS = ['episodes', 'seasons', 'cast', 'crew', 'images'];

const IMAGE_PATH = /^(medium_portrait|medium_landscape|original_untouched)\/\d{1,7}\/\d{1,10}\.(jpg|jpeg|png)$/;

/** Caminho de uma imagem devolvida pela API, ou null se apontar para qualquer outro lugar. */
export function imagePath(url: string | null | undefined): string | null {
  if (!url?.startsWith(`${IMAGE_URL}/`)) return null;
  const path = url.slice(IMAGE_URL.length + 1);
  return IMAGE_PATH.test(path) ? path : null;
}

export const isImagePath = (path: string) => IMAGE_PATH.test(path);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** As sinopses vêm em HTML: o catálogo guarda só o texto. */
export function plainText(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\s*(br|\/p|\/li|\/div)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? entity;
      const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    })
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
    .slice(0, 4000);
  return text || null;
}

export type TvmazeFailure = 'rate' | 'not_found' | 'unavailable';

const MESSAGES: Record<TvmazeFailure, string> = {
  rate: 'O TVmaze limitou as requisições. Tente novamente em alguns minutos.',
  not_found: 'O registro não existe no TVmaze.',
  unavailable: 'Não foi possível falar com o TVmaze.',
};

/** Mensagens fixas: URL e corpo da resposta nunca saem daqui. */
export class TvmazeError extends Error {
  constructor(readonly kind: TvmazeFailure) {
    super(MESSAGES[kind]);
    this.name = 'TvmazeError';
  }
}

export type ShowCache = Map<number, { at: number; show: Show }>;

export interface TvmazeClientOptions {
  /** Origem de um simulador local, só em testes (validada na configuração). */
  testUrl?: string | null;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  minIntervalMs?: number;
  /** Compartilhado entre os pedidos: vários episódios novos da mesma série custam uma consulta. */
  cache?: ShowCache;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Próximo horário livre, por origem, compartilhado pelo processo. */
const slots = new Map<string, number>();

async function body(response: Response, limit: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new TvmazeError('unavailable');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const isImage = (data: Buffer) =>
  (data[0] === 0xff && data[1] === 0xd8) || data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

export class TvmazeClient {
  constructor(private readonly options: TvmazeClientOptions = {}) {}

  private async slot(origin: string, interval: number): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, slots.get(origin) ?? 0);
    slots.set(origin, at + interval);
    if (at > now) await (this.options.sleep ?? pause)(at - now);
  }

  private async request<T>(url: URL, accept: string, interval: number, read: (response: Response) => Promise<T>) {
    const send = this.options.fetch ?? fetch;
    const sleep = this.options.sleep ?? pause;
    for (let attempt = 1; ; attempt += 1) {
      await this.slot(url.origin, this.options.minIntervalMs ?? interval);
      let response: Response;
      try {
        response = await send(url, {
          headers: { accept, 'user-agent': USER_AGENT },
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.ok) return await read(response);
      } catch (error) {
        if (error instanceof TvmazeError) throw error;
        if (attempt >= 2) throw new TvmazeError('unavailable');
        await sleep(500);
        continue;
      }
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 404) throw new TvmazeError('not_found');
      const limited = response.status === 429;
      if (attempt >= (limited ? ATTEMPTS_WHEN_LIMITED : 2)) throw new TvmazeError(limited ? 'rate' : 'unavailable');
      const retryAfter = Number(response.headers.get('retry-after'));
      // Sem Retry-After, a documentação pede para recuar alguns segundos.
      const wait = retryAfter > 0 ? retryAfter * 1000 : attempt * (limited ? 2500 : 500);
      await sleep(Math.min(MAX_WAIT_MS, wait));
    }
  }

  private async json<T>(path: string, query: [string, string][] = []): Promise<T> {
    const url = new URL(`${this.options.testUrl ?? API_URL}${path}`);
    for (const [name, value] of query) url.searchParams.append(name, value);
    return this.request(url, 'application/json', API_INTERVAL_MS, async (response) => {
      const text = (await body(response, MAX_JSON_BYTES)).toString('utf8');
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new TvmazeError('unavailable');
      }
    });
  }

  /** Confere a conexão sem enviar nada do acervo. */
  async check(): Promise<void> {
    await this.json('/shows/1');
  }

  search(query: string): Promise<{ show?: Show }[]> {
    return this.json('/search/shows', [['q', query]]);
  }

  /** Série com episódios, temporadas, elenco, equipe e imagens em uma só chamada. */
  async show(id: number, { fresh = false } = {}): Promise<Show> {
    const { cache } = this.options;
    const known = cache?.get(id);
    if (!fresh && known && Date.now() - known.at < CACHE_TTL_MS) return known.show;
    const show = await this.json<Show>(
      `/shows/${id}`,
      EMBEDS.map((name) => ['embed[]', name]),
    );
    if (cache) {
      if (cache.size >= CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
      cache.set(id, { at: Date.now(), show });
    }
    return show;
  }

  async image(path: string): Promise<Buffer> {
    if (!isImagePath(path)) throw new TvmazeError('not_found');
    const base = this.options.testUrl ? `${this.options.testUrl}/uploads/images` : IMAGE_URL;
    return this.request(new URL(`${base}/${path}`), 'image/jpeg, image/png', 100, async (response) => {
      const data = await body(response, MAX_IMAGE_BYTES);
      if (!isImage(data)) throw new TvmazeError('unavailable');
      return data;
    });
  }
}

// Só os campos usados; tudo é tratado como opcional.
interface Image {
  medium?: string;
  original?: string;
}

interface Person {
  id?: number;
  name?: string;
  image?: Image | null;
}

export interface Show {
  id: number;
  name?: string;
  type?: string;
  url?: string;
  language?: string | null;
  premiered?: string | null;
  genres?: string[];
  rating?: { average?: number | null };
  network?: { name?: string } | null;
  webChannel?: { name?: string } | null;
  summary?: string | null;
  image?: Image | null;
  _embedded?: {
    episodes?: {
      season?: number;
      number?: number | null;
      name?: string;
      airdate?: string;
      summary?: string | null;
      image?: Image | null;
    }[];
    seasons?: { number?: number; name?: string; summary?: string | null; image?: Image | null }[];
    cast?: { person?: Person; character?: { name?: string } }[];
    crew?: { type?: string; person?: Person }[];
    images?: { type?: string | null; main?: boolean; resolutions?: { original?: { url?: string } } }[];
  };
}
