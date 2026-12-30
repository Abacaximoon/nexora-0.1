import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ImportError, QueueUnavailableError } from '@nexora/catalog';
import { Prisma } from '@nexora/database';
import { MediaError } from '@nexora/media';
import type { ApiErrorBody } from '@nexora/shared';
import type { Response } from 'express';
import { EngineError } from '../metadata/errors';
import { ProviderError } from '../metadata/types';
import { TmdbError } from '../tmdb/client';
import { TvmazeError } from '../tvmaze/client';
import { AppError } from './errors';

const STATUS_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'TOO_MANY_REQUESTS',
};

export function toErrorResponse(exception: unknown): { status: number; body: ApiErrorBody } {
  const make = (status: number, code: string, message: string, details?: unknown) => ({
    status,
    body: { error: { code, message, ...(details === undefined ? {} : { details }) } },
  });

  if (exception instanceof AppError) {
    return make(exception.getStatus(), exception.code, exception.message, exception.details);
  }
  if (exception instanceof EngineError) return make(exception.status, exception.code, exception.message);
  // Mensagem fixa: o que foi procurado e onde não saem na resposta.
  if (exception instanceof ProviderError) {
    return make(503, 'METADATA_UNAVAILABLE', 'Não foi possível falar com o provedor de informações.');
  }
  if (exception instanceof TmdbError) {
    const [status, code] = (
      {
        auth: [502, 'TMDB_AUTH_FAILED'],
        rate: [429, 'TMDB_RATE_LIMITED'],
        not_found: [404, 'NOT_FOUND'],
        unavailable: [502, 'TMDB_UNAVAILABLE'],
      } as const
    )[exception.kind];
    return make(status, code, exception.message);
  }
  if (exception instanceof TvmazeError) {
    // A mensagem é fixa por tipo: título procurado e URL nunca chegam à resposta nem ao log.
    const [status, code] = (
      {
        rate: [429, 'TVMAZE_RATE_LIMITED'],
        not_found: [404, 'NOT_FOUND'],
        unavailable: [502, 'TVMAZE_UNAVAILABLE'],
      } as const
    )[exception.kind];
    return make(status, code, exception.message);
  }
  if (exception instanceof MediaError) {
    const status = {
      PATH_NOT_ALLOWED: 400,
      PATH_UNAVAILABLE: 400,
      NO_VIDEO_STREAM: 422,
      PROBE_FAILED: 422,
      FFMPEG_UNAVAILABLE: 503,
      FILE_OPERATION_FAILED: 500,
      THUMBNAIL_FAILED: 500,
    }[exception.code];
    return make(status, exception.code, exception.message);
  }
  if (exception instanceof ImportError) {
    return make(exception.code === 'INSUFFICIENT_STORAGE' ? 507 : 409, exception.code, exception.message);
  }
  if (exception instanceof QueueUnavailableError) {
    return make(503, 'QUEUE_UNAVAILABLE', exception.message);
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const code = STATUS_CODES[status] ?? 'HTTP_ERROR';
    const message =
      status === 404
        ? 'Rota não encontrada.'
        : status === 400
          ? 'Requisição inválida.'
          : exception.message;
    return make(status, code, message);
  }
  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    if (exception.code === 'P2002') return make(409, 'CONFLICT', 'Já existe um registro com esses dados.');
    if (exception.code === 'P2003') return make(409, 'CONFLICT', 'O registro está em uso ou referencia algo inexistente.');
    if (exception.code === 'P2025') return make(404, 'NOT_FOUND', 'Recurso não encontrado.');
    if (['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(exception.code)) {
      return make(503, 'DATABASE_UNAVAILABLE', 'Banco de dados indisponível.');
    }
  }
  if (exception instanceof Prisma.PrismaClientInitializationError) {
    return make(503, 'DATABASE_UNAVAILABLE', 'Banco de dados indisponível.');
  }
  // Erros do body-parser chegam como Error com status/type.
  const status = (exception as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return make(status, STATUS_CODES[status] ?? 'BAD_REQUEST', 'Requisição inválida.');
  }
  return make(HttpStatus.INTERNAL_SERVER_ERROR, 'INTERNAL_ERROR', 'Erro interno do servidor.');
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');
  private readonly providers = new Logger('Providers');

  catch(exception: unknown, host: ArgumentsHost): void {
    const { status, body } = toErrorResponse(exception);
    // Fornecedor fora do ar não é erro interno: basta um aviso.
    if (exception instanceof TvmazeError || exception instanceof ProviderError) this.providers.warn(exception.message);
    else if (status >= 500) {
      this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    }
    const response = host.switchToHttp().getResponse<Response>();
    if (!response.headersSent) response.status(status).json(body);
  }
}
