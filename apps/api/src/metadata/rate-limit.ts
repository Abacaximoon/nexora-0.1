/** Limite das chamadas de saída a cada provedor (fila FIFO com janela deslizante). */

export interface RequestWindow {
  maxRequests: number;
  windowMs: number;
}

export interface RequestLimiterOptions extends RequestWindow {
  minIntervalMs?: number;
  /** Janelas adicionais que valem ao mesmo tempo (ex.: Jikan, por segundo e por minuto). */
  also?: readonly RequestWindow[];
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class RequestLimiter {
  private readonly windows: readonly RequestWindow[];
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly minIntervalMs: number;
  /** Instantes das últimas liberações, em ordem. */
  private readonly hits: number[] = [];
  private lastAt = -Infinity;
  private blockedUntil = 0;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(options: RequestLimiterOptions) {
    this.windows = [options, ...(options.also ?? [])].filter((window) => Number.isFinite(window.maxRequests));
    if (this.windows.some((window) => window.maxRequests < 1)) throw new RangeError('maxRequests deve ser >= 1');
    this.minIntervalMs = options.minIntervalMs ?? 0;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? pause;
  }

  /** Resolve quando a chamada puder sair, na ordem dos pedidos. */
  acquire(): Promise<void> {
    const turn = this.tail.then(() => this.wait());
    this.tail = turn.catch(() => undefined);
    return turn;
  }

  /** Nada sai antes deste instante (Retry-After, X-RateLimit-Reset). Nunca encurta um bloqueio. */
  blockUntil(timestampMs: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, timestampMs);
  }

  private async wait(): Promise<void> {
    let time = this.now();
    for (;;) {
      let ready = Math.max(this.blockedUntil, this.lastAt + this.minIntervalMs);
      for (const { maxRequests, windowMs } of this.windows) {
        const oldest = this.hits[this.hits.length - maxRequests];
        if (oldest !== undefined) ready = Math.max(ready, oldest + windowMs);
      }
      if (ready <= time) break;
      await this.sleep(ready - time);
      // O timer pode disparar um pouco antes: considera o alvo alcançado, sem repetir a espera.
      time = Math.max(this.now(), ready);
    }
    this.lastAt = time;
    const keep = Math.max(0, ...this.windows.map((window) => window.maxRequests));
    this.hits.push(time);
    if (this.hits.length > keep) this.hits.splice(0, this.hits.length - keep);
  }
}

/** Limites de referência de cada provedor. */
export const PROVIDER_LIMITS = {
  tvmaze: { maxRequests: 20, windowMs: 10_000 },
  /** Os cabeçalhos X-RateLimit-* podem bloquear antes disso. */
  anilist: { maxRequests: 30, windowMs: 60_000 },
  jikan: { maxRequests: 3, windowMs: 1_000, also: [{ maxRequests: 60, windowMs: 60_000 }] },
  /** Conservador. */
  kitsu: { maxRequests: 1, windowMs: 1_000 },
  wikidata: { maxRequests: 5, windowMs: 1_000, minIntervalMs: 200 },
} as const satisfies Record<string, RequestLimiterOptions>;
