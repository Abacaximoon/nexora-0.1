/**
 * Cliente HTTP dos provedores de metadados: lista de hosts permitidos, limite de chamadas,
 * repetição com recuo, cache com reserva offline e deduplicação de pedidos simultâneos.
 */
import { PROVIDER_LIMITS, RequestLimiter } from './rate-limit';
import { ProviderError } from './types';
import type { EngineProviderId, ProviderAdapter, ProviderCacheEntry, ProviderCacheStore } from './types';

const DEFAULT_ATTEMPTS = 3;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_TTL_MS = 24 * 60 * 60_000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_RETRY_AFTER_MS = 30_000;
/** Teto para X-RateLimit-Reset: um relógio errado não pode travar a fila por horas. */
const MAX_RESET_WAIT_MS = 5 * 60_000;
const BACKOFF_BASE_MS = 500;
const BACKOFF_MAX_MS = 8_000;

export interface ProviderHttpOptions {
  provider: EngineProviderId;
  allowedHosts: readonly string[];
  userAgent: string;
  cache?: ProviderCacheStore;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Sorteio do jitter, entre 0 e 1. */
  random?: () => number;
  /** Deve ser compartilhado entre as instâncias do mesmo provedor. */
  limiter?: RequestLimiter;
  maxAttempts?: number;
  timeoutMs?: number;
  /**
   * Só para testes: os pedidos permitidos saem para este simulador em loopback (http), mantendo
   * caminho e consulta. A lista de hosts continua valendo para o endereço original.
   */
  testBaseUrl?: string;
}

/** Troca a origem pela do simulador; o endereço lógico (o do provedor) já passou pela lista de hosts. */
export function testAddress(url: URL, testBaseUrl: string | undefined): string {
  return testBaseUrl ? new URL(`${url.pathname}${url.search}`, testBaseUrl).href : url.href;
}

export interface ProviderRequest {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  /** Informe somente em consultas idempotentes (inclusive POST de leitura, como GraphQL). */
  cacheKey?: string;
  /** Validade no cache; o padrão é 24 h. */
  ttlMs?: number;
  /** Ignora o que está no cache (inclusive a reserva offline); a resposta nova é gravada. */
  fresh?: boolean;
  parse?: 'json' | 'text';
}

export interface ProviderResponse<T> {
  data: T;
  fromCache: boolean;
  /** Entrada vencida, devolvida porque o provedor não respondeu. */
  stale: boolean;
}

interface Raw {
  text: string;
  fromCache: boolean;
  stale: boolean;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const looksLikeHtml = (text: string) => /^\s*<(!doctype\s+html|html)\b/i.test(text);

export class ProviderHttp {
  private readonly hosts: ReadonlySet<string>;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly limiter: RequestLimiter;
  private readonly inFlight = new Map<string, Promise<Raw>>();

  constructor(private readonly options: ProviderHttpOptions) {
    this.hosts = new Set(options.allowedHosts.map((host) => host.toLowerCase()));
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? pause;
    // Sem limite próprio, ainda é preciso respeitar os bloqueios pedidos pelo servidor.
    this.limiter =
      options.limiter ?? new RequestLimiter({ maxRequests: Infinity, windowMs: 0, now: this.now, sleep: this.sleep });
  }

  async request<T>(input: ProviderRequest): Promise<ProviderResponse<T>> {
    const url = this.allowed(input.url);
    const parse = input.parse ?? 'json';
    const identity = input.cacheKey ?? [input.method ?? 'GET', url.href, input.headers ?? {}, input.body ?? ''];
    const key = JSON.stringify([identity, parse, input.fresh === true]);

    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = this.load(url, input, parse).finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, pending);
    }
    const { text, fromCache, stale } = await pending;
    // Cada chamador recebe o seu objeto: quem alterar o resultado não afeta os outros.
    return { data: this.parse(text, parse) as T, fromCache, stale };
  }

  private fail(kind: ProviderError['kind'], details?: { status?: number; retryAfterMs?: number }) {
    return new ProviderError(kind, this.options.provider, details);
  }

  private allowed(address: string, base?: URL): URL {
    let url: URL;
    try {
      url = new URL(address, base);
    } catch {
      throw this.fail('blocked');
    }
    const simulated = this.options.testBaseUrl !== undefined && url.origin === new URL(this.options.testBaseUrl).origin;
    const permitted =
      !url.username &&
      !url.password &&
      (simulated || (url.protocol === 'https:' && !url.port && this.hosts.has(url.hostname)));
    if (!permitted) throw this.fail('blocked');
    return url;
  }

  private parse(text: string, mode: 'json' | 'text'): unknown {
    if (looksLikeHtml(text)) throw this.fail('bad_response');
    if (mode === 'text') return text;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw this.fail('bad_response');
    }
  }

  private async load(url: URL, input: ProviderRequest, parse: 'json' | 'text'): Promise<Raw> {
    const { cache } = this.options;
    const cacheKey = cache && input.cacheKey ? `${this.options.provider}:${input.cacheKey}` : null;

    let known: ProviderCacheEntry | null = null;
    if (cacheKey && !input.fresh) {
      // Falha do cache não impede a consulta.
      known = await cache!.get(cacheKey).catch(() => null);
      if (known) {
        try {
          this.parse(known.body, parse);
        } catch {
          known = null;
        }
      }
      if (known && known.expiresAt.getTime() > this.now()) {
        return { text: known.body, fromCache: true, stale: false };
      }
    }

    let text: string;
    try {
      text = await this.send(url, input, parse);
      this.parse(text, parse);
    } catch (error) {
      const offline = error instanceof ProviderError && (error.kind === 'unavailable' || error.kind === 'rate_limited');
      if (offline && known) return { text: known.body, fromCache: true, stale: true };
      throw error;
    }

    if (cacheKey) {
      const time = this.now();
      await cache!
        .set(cacheKey, text, new Date(time + (input.ttlMs ?? DEFAULT_TTL_MS)), new Date(time))
        .catch(() => undefined);
    }
    return { text, fromCache: false, stale: false };
  }

  /** Faz as tentativas até obter um corpo 2xx. */
  private async send(url: URL, input: ProviderRequest, parse: 'json' | 'text'): Promise<string> {
    const attempts = this.options.maxAttempts ?? DEFAULT_ATTEMPTS;
    for (let attempt = 1; ; attempt += 1) {
      let response: Response;
      try {
        response = await this.follow(url, input, parse);
        if (response.ok) return await this.read(response);
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        // Rede, tempo esgotado ou conexão interrompida.
        if (attempt >= attempts) throw this.fail('unavailable');
        await this.sleep(this.backoff(attempt));
        continue;
      }

      await response.body?.cancel().catch(() => undefined);
      const { status } = response;
      const limited = status === 429;
      if (!limited && status < 500 && status !== 408) {
        if (status === 404) throw this.fail('not_found', { status });
        throw this.fail(status < 400 ? 'bad_response' : 'http', { status });
      }

      const asked = this.retryAfter(response);
      const wait = asked === null ? this.backoff(attempt) : Math.min(MAX_RETRY_AFTER_MS, asked);
      // Os demais pedidos da fila também precisam esperar.
      if (limited) this.limiter.blockUntil(this.now() + wait);
      if (attempt >= attempts) {
        throw this.fail(limited ? 'rate_limited' : 'unavailable', { status, retryAfterMs: asked ?? undefined });
      }
      await this.sleep(wait);
    }
  }

  /** Uma tentativa, seguindo redirecionamentos apenas para hosts permitidos. */
  private async follow(start: URL, input: ProviderRequest, parse: 'json' | 'text'): Promise<Response> {
    const send = this.options.fetchImpl ?? fetch;
    const headers: Record<string, string> = { accept: parse === 'json' ? 'application/json' : 'text/plain, */*' };
    for (const [name, value] of Object.entries(input.headers ?? {})) headers[name.toLowerCase()] = value;
    headers['user-agent'] = this.options.userAgent;

    let url = start;
    let method = input.method ?? 'GET';
    let body = input.body;

    for (let hops = 0; ; hops += 1) {
      await this.limiter.acquire();
      // O prazo começa depois da fila e vale também para a leitura do corpo.
      const response = await send(testAddress(url, this.options.testBaseUrl), {
        method,
        headers: { ...headers },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
      this.observe(response);

      const location = response.headers.get('location');
      if (![301, 302, 303, 307, 308].includes(response.status) || !location) return response;
      await response.body?.cancel().catch(() => undefined);
      if (hops >= MAX_REDIRECTS) throw this.fail('blocked', { status: response.status });
      const next = this.allowed(location, url);
      if (next.origin !== url.origin) delete headers.authorization;
      if (response.status === 303 || (method === 'POST' && response.status < 303)) {
        method = 'GET';
        body = undefined;
        delete headers['content-type'];
      }
      url = next;
    }
  }

  /** Cota esgotada informada pelo servidor (AniList): segura a fila até a renovação. */
  private observe(response: Response): void {
    if (response.headers.get('x-ratelimit-remaining')?.trim() !== '0') return;
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    // Só o formato de época em segundos.
    if (reset > 1e9) this.limiter.blockUntil(Math.min(reset * 1000, this.now() + MAX_RESET_WAIT_MS));
  }

  /** Espera pedida pelo servidor, em ms (segundos, data HTTP ou renovação da cota). */
  private retryAfter(response: Response): number | null {
    const header = response.headers.get('retry-after')?.trim();
    if (header) {
      if (/^\d+$/.test(header)) return Number(header) * 1000;
      const date = Date.parse(header);
      if (!Number.isNaN(date)) return Math.max(0, date - this.now());
    }
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    return response.status === 429 && reset > 1e9 ? Math.max(0, reset * 1000 - this.now()) : null;
  }

  /** Exponencial com jitter: entre metade e o valor cheio de 500 ms, 1 s, 2 s… até 8 s. */
  private backoff(attempt: number): number {
    const full = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1));
    return Math.round((full / 2) * (1 + (this.options.random ?? Math.random)()));
  }

  private async read(response: Response): Promise<string> {
    const invalid = async () => {
      await response.body?.cancel().catch(() => undefined);
      throw this.fail('bad_response', { status: response.status });
    };
    if (response.headers.get('content-type')?.toLowerCase().includes('text/html')) await invalid();
    if (Number(response.headers.get('content-length')) > MAX_BODY_BYTES) await invalid();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      // Sair do laço já cancela o fluxo.
      if (size > MAX_BODY_BYTES) throw this.fail('bad_response', { status: response.status });
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
}

/** Um limite por provedor, compartilhado pelo processo. */
const sharedLimiters = new Map<EngineProviderId, RequestLimiter>();

/** Cliente pronto para um adapter: hosts dele e o limite de referência do provedor. */
export function createProviderHttp(
  adapter: Pick<ProviderAdapter, 'id' | 'hosts'>,
  options: Omit<ProviderHttpOptions, 'provider' | 'allowedHosts'>,
): ProviderHttp {
  let limiter = options.limiter ?? sharedLimiters.get(adapter.id);
  if (!limiter) {
    limiter = new RequestLimiter(PROVIDER_LIMITS[adapter.id]);
    sharedLimiters.set(adapter.id, limiter);
  }
  return new ProviderHttp({ ...options, provider: adapter.id, allowedHosts: adapter.hosts, limiter });
}
