import { parseRange } from '@nexora/media';
import type { Request, Response } from 'express';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { AppError } from '../core/errors';

export const fileUnavailable = (status = 404) =>
  new AppError(status, 'FILE_UNAVAILABLE', 'O arquivo não está disponível no momento.');

export function contentDisposition(fileName: string, type: 'inline' | 'attachment' = 'inline'): string {
  const encoded = encodeURIComponent(fileName.replace(/[\u0000-\u001f\u007f]/g, '')).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename*=UTF-8''${encoded}`;
}

/** Envia um arquivo em streaming com suporte a Range e HEAD. */
export async function sendFile(
  request: Request,
  response: Response,
  absolutePath: string,
  fileName: string,
  contentType: string,
  disposition: 'inline' | 'attachment' = 'inline',
): Promise<void> {
  const info = await stat(absolutePath).catch(() => null);
  if (!info?.isFile()) throw fileUnavailable();

  const range = parseRange(request.headers.range, info.size);
  response.setHeader('Accept-Ranges', 'bytes');
  if (range.type === 'invalid') {
    response.setHeader('Content-Range', `bytes */${info.size}`);
    throw new AppError(416, 'RANGE_NOT_SATISFIABLE', 'Intervalo de bytes inválido.');
  }
  const start = range.type === 'partial' ? range.start : 0;
  const end = range.type === 'partial' ? range.end : info.size - 1;
  response.status(range.type === 'partial' ? 206 : 200);
  if (range.type === 'partial') response.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`);
  response.setHeader('Content-Type', contentType);
  response.setHeader('Content-Length', end - start + 1);
  response.setHeader('Content-Disposition', contentDisposition(fileName, disposition));
  response.setHeader('Cache-Control', 'private, max-age=0');

  if (request.method === 'HEAD' || info.size === 0) {
    response.end();
    return;
  }
  try {
    // pipeline fecha o arquivo quando o cliente desconecta.
    await pipeline(createReadStream(absolutePath, { start, end }), response);
  } catch {
    response.destroy();
  }
}
