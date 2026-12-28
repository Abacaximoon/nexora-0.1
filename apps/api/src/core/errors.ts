import { HttpException, HttpStatus } from '@nestjs/common';

export class AppError extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message, status);
  }
}

export const notFound = (message = 'Recurso não encontrado.') =>
  new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', message);
export const badRequest = (code: string, message: string, details?: unknown) =>
  new AppError(HttpStatus.BAD_REQUEST, code, message, details);
export const conflict = (code: string, message: string) =>
  new AppError(HttpStatus.CONFLICT, code, message);
export const forbidden = (message = 'Você não tem permissão para esta ação.') =>
  new AppError(HttpStatus.FORBIDDEN, 'FORBIDDEN', message);
export const unauthorized = () =>
  new AppError(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED', 'Faça login para continuar.');
