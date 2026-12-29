import { Inject, Injectable } from '@nestjs/common';
import type { SessionUser } from '@nexora/shared';
import type { Request, Response } from 'express';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { visibleItems } from '../core/access';
import { ENV, type AppEnv } from '../core/env';
import { notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';

/** Só os formatos gravados pelo Nexora: nada de outras subpastas, `..` ou caminhos absolutos. */
const LOCAL_PATH = /^(thumbnails\/[0-9a-f-]{36}|tmdb\/[0-9a-f]{32})\.jpg$/;

const missing = () => notFound('Arte não encontrada.');

@Injectable()
export class ArtworkService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  /** Arte local de uma obra (ou episódio de uma obra) que o usuário pode ver. */
  async send(id: string, user: SessionUser, request: Request, response: Response): Promise<void> {
    const access = visibleItems(user);
    const artwork = await this.prisma.artwork.findFirst({
      where: {
        id,
        localPath: { not: null },
        OR: [
          { mediaItem: access },
          { season: { series: { mediaItem: access } } },
          { episode: { season: { series: { mediaItem: access } } } },
          { person: { credits: { some: { mediaItem: access } } } },
        ],
      },
      select: { localPath: true },
    });
    if (!artwork?.localPath || !LOCAL_PATH.test(artwork.localPath)) throw missing();

    const handle = await open(path.join(this.env.cacheDir, artwork.localPath), 'r').catch(() => null);
    if (!handle) throw missing();
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw missing();
      response.setHeader('Content-Type', 'image/jpeg');
      response.setHeader('Content-Length', info.size);
      // O id muda quando a imagem é refeita, então a URL nunca fica desatualizada.
      response.setHeader('Cache-Control', 'private, max-age=604800, immutable');
      if (request.method === 'HEAD') {
        response.end();
        return;
      }
      try {
        // Lê pelo mesmo descritor: a limpeza pode apagar o arquivo enquanto ele é enviado.
        await pipeline(handle.createReadStream(), response);
      } catch {
        response.destroy();
      }
    } finally {
      await handle.close();
    }
  }
}
