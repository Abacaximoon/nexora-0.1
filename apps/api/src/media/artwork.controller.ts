import { Controller, Get, Param, ParseUUIDPipe, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { AuthContext } from '../core/request';
import { ArtworkService } from './artwork.service';

@ApiTags('media')
@ApiCookieAuth()
@RequirePermissions('library.view')
@Controller('artwork')
export class ArtworkController {
  constructor(private readonly artwork: ArtworkService) {}

  // HEAD também chega aqui (o Express o associa à rota GET).
  @ApiProduces('image/jpeg')
  @Get(':id')
  image(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return this.artwork.send(id, auth.user, request, response);
  }
}
