export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiOptions extends Omit<RequestInit, 'body'> {
  /** Serializado como JSON. */
  body?: unknown;
  /** Para rotas em que 200 e 202 significam coisas diferentes. */
  onStatus?: (status: number) => void;
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; details?: unknown };
}

export async function apiFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { body, headers, onStatus, ...init } = options;
  const requestHeaders = new Headers(headers);
  requestHeaders.set('Accept', 'application/json');
  if (body !== undefined) requestHeaders.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: requestHeaders,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'NETWORK_ERROR', 'Não foi possível conectar ao servidor. Verifique sua rede.');
  }

  onStatus?.(response.status);
  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let data: unknown;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
  }

  if (!response.ok) {
    const error = (data as ErrorEnvelope | undefined)?.error;
    throw new ApiError(
      response.status,
      error?.code ?? 'HTTP_ERROR',
      error?.message ?? `O servidor respondeu com erro (${response.status}).`,
      error?.details,
    );
  }

  if (text && data === undefined) {
    throw new ApiError(response.status, 'INVALID_RESPONSE', 'Resposta inválida do servidor.');
  }
  return data as T;
}

/** Aceita listas puras ou envelopadas ({ [key]: [...] } / { items: [...] }). */
export function unwrapList<T>(data: unknown, key: string): T[] {
  if (Array.isArray(data)) return data as T[];
  const record = data as Record<string, unknown> | null | undefined;
  const list = record?.[key] ?? record?.items;
  if (Array.isArray(list)) return list as T[];
  throw new ApiError(200, 'INVALID_RESPONSE', 'Resposta inesperada do servidor.');
}

/** Aceita o objeto puro ou envelopado ({ [key]: {...} }). */
export function unwrapItem<T>(data: unknown, key: string): T {
  const record = data as Record<string, unknown> | null | undefined;
  return (record?.[key] ?? data) as T;
}
