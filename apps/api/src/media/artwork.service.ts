import { Inject, Injectable } from '@nestjs/common';
import { isDownloadedImage } from '@nexora/catalog';
import type { ArtworkType } from '@nexora/database';
import type { SessionUser } from '@nexora/shared';
import type { Request, Response } from 'express';
import { open, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { visibleItems } from '../core/access';
import { ENV, type AppEnv } from '../core/env';
import { notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';

/** Só os formatos gravados pelo Nexora: nada de outras subpastas, `..` ou caminhos absolutos. */
const LOCAL_PATH =
  /^((thumbnails\/[0-9a-f-]{36}|(tmdb|tvmaze)\/[0-9a-f]{32})\.jpg|tvmaze\/[0-9a-f]{32}\.png|(anilist|kitsu|jikan|wikidata)\/[0-9a-f]{32}\.(jpg|png))$/;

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
      select: { localPath: true, type: true, mediaItemId: true, seasonId: true, episodeId: true },
    });
    if (!artwork?.localPath || !LOCAL_PATH.test(artwork.localPath)) throw missing();

    let handle = await this.open(artwork.localPath);
    let stale = false;
    if (!handle && isDownloadedImage(artwork.localPath)) {
      // Sumiu do cache e pode não voltar (sem conexão ou consentimento): o quadro do vídeo cobre.
      handle = await this.openFrame(artwork);
      stale = handle !== null;
    }
    if (!handle) throw missing();
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw missing();
      response.setHeader('Content-Type', !stale && artwork.localPath.endsWith('.png') ? 'image/png' : 'image/jpeg');
      response.setHeader('Content-Length', info.size);
      // O id muda quando a imagem é refeita, então a URL nunca fica desatualizada. A reserva não é
      // guardada: a mesma URL volta a mostrar a imagem baixada quando ela for reposta.
      response.setHeader('Cache-Control', stale ? 'private, no-cache' : 'private, max-age=604800, immutable');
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

  private open(localPath: string): Promise<FileHandle | null> {
    return open(path.join(this.env.cacheDir, localPath), 'r').catch(() => null);
  }

  /** Arte tirada do vídeo para o mesmo dono e tipo. O acesso ao dono já foi conferido. */
  private async openFrame(artwork: {
    type: ArtworkType;
    mediaItemId: string | null;
    seasonId: string | null;
    episodeId: string | null;
  }): Promise<FileHandle | null> {
    const { type, mediaItemId, seasonId, episodeId } = artwork;
    // Fotos de pessoas não têm equivalente no vídeo.
    const owner = mediaItemId ? { mediaItemId } : seasonId ? { seasonId } : episodeId ? { episodeId } : null;
    if (!owner) return null;
    const rows = await this.prisma.artwork.findMany({
      where: { ...owner, type, localPath: { startsWith: 'thumbnails/' } },
      select: { localPath: true },
      orderBy: { createdAt: 'desc' },
    });
    for (const { localPath } of rows) {
      const handle = localPath && LOCAL_PATH.test(localPath) ? await this.open(localPath) : null;
      if (handle) return handle;
    }
    return null;
  }
}
