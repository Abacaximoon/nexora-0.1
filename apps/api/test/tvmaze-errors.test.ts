/** Falhas do TVmaze nas rotas (busca e prévia) viram respostas seguras, não erro interno. */
import { describe, expect, it } from 'vitest';
import { toErrorResponse } from '../src/core/exception.filter';
import { TvmazeError } from '../src/tvmaze/client';

describe('erros do TVmaze na API', () => {
  it.each([
    ['rate', 429, 'TVMAZE_RATE_LIMITED'],
    ['unavailable', 502, 'TVMAZE_UNAVAILABLE'],
    ['not_found', 404, 'NOT_FOUND'],
  ] as const)('%s vira %i', (kind, status, code) => {
    const response = toErrorResponse(new TvmazeError(kind));
    expect(response).toEqual({ status, body: { error: { code, message: expect.stringContaining('TVmaze') } } });
    expect(response.body.error.message).not.toMatch(/https?:|\/search|\/shows|\?q=/);
  });
});
