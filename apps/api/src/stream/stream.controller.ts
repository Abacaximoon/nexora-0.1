import { Controller, Get, Param, ParseUUIDPipe, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { decodeSubtitle, srtToVtt, videoMimeType } from '@nexora/media';
import type { SessionUser } from '@nexora/shared';
import type { Request, Response } from 'express';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { visibleItems } from '../core/access';
import { AppError, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import type { AuthContext } from '../core/request';
import { isConvertible } from '../media/playable.service';
import { StorageService } from '../storage/storage.service';
import { fileUnavailable, sendFile } from './send-file';

const MAX_SUBTITLE_BYTES = 10 * 1024 * 1024;

@ApiTags('stream')
@ApiCookieAuth()
@RequirePermissions('playback.watch')
@Controller('stream/files')
export class StreamController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  private async file(fileId: string, user: SessionUser) {
    const access = visibleItems(user);
    const file = await this.prisma.mediaFile.findFirst({
      where: {
        id: fileId,
        version: {
          OR: [{ mediaItem: access }, { episode: { season: { series: { mediaItem: access } } } }],
        },
      },
      include: { storageLocation: true },
    });
    if (!file) throw notFound('Arquivo não encontrado.');
    if (file.availability !== 'AVAILABLE') throw fileUnavailable(410);
    return file;
  }

  /** O caminho vem sempre do banco, nunca do cliente, e é revalidado a cada acesso. */
  private async resolve(locationPath: string, relativePath: string): Promise<string> {
    try {
      return await this.storage.guard.resolveInside(locationPath, relativePath);
    } catch {
      throw fileUnavailable();
    }
  }

  // HEAD também chega aqui (o Express o associa à rota GET).
  @Get(':fileId')
  async stream(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const file = await this.file(fileId, auth.user);
    const absolute = await this.resolve(file.storageLocation.path, file.relativePath);
    const name = path.posix.basename(file.relativePath);
    await sendFile(request, response, absolute, name, videoMimeType(name));
  }

  /** O arquivo original como anexo. A permissão é própria: assistir não dá direito a este botão. */
  @RequirePermissions('library.view', 'media.download')
  @Get(':fileId/download')
  async download(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const file = await this.file(fileId, auth.user);
    const absolute = await this.resolve(file.storageLocation.path, file.relativePath);
    const name = path.posix.basename(file.relativePath);
    await sendFile(request, response, absolute, name, videoMimeType(name), 'attachment');
  }

  @Get(':fileId/subtitles/:trackId.vtt')
  async subtitle(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Param('trackId', ParseUUIDPipe) trackId: string,
    @CurrentUser() auth: AuthContext,
    @Res() response: Response,
  ) {
    const file = await this.file(fileId, auth.user);
    const track = await this.prisma.subtitleTrack.findFirst({
      where: { id: trackId, versionId: file.versionId },
    });
    if (!track) throw notFound('Legenda não encontrada.');
    if (!isConvertible(track)) {
      throw new AppError(415, 'SUBTITLE_FORMAT_UNSUPPORTED', 'Este formato de legenda ainda não é suportado.');
    }
    // A legenda precisa estar na mesma pasta do vídeo.
    if (path.posix.dirname(track.externalPath!) !== path.posix.dirname(file.relativePath)) {
      throw fileUnavailable();
    }
    const absolute = await this.resolve(file.storageLocation.path, track.externalPath!);
    const info = await stat(absolute).catch(() => null);
    if (!info?.isFile() || info.size > MAX_SUBTITLE_BYTES) throw fileUnavailable();
    const source = decodeSubtitle(await readFile(absolute));
    response.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    response.setHeader('Cache-Control', 'private, max-age=0');
    response.send(/^(srt|subrip)$/i.test(track.format) ? srtToVtt(source) : source);
  }
}
