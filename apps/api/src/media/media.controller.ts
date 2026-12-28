import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Put, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { AuthContext } from '../core/request';
import { PlaybackQueryDto, UpdateEpisodeDto, UpdateMediaDto } from './media.dto';
import { MediaService } from './media.service';
import { PlayableService } from './playable.service';

@ApiTags('media')
@ApiCookieAuth()
@RequirePermissions('library.view')
@Controller()
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly playable: PlayableService,
  ) {}

  @Get('media/:id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.media.detail(id, auth.user);
  }

  @RequirePermissions('library.view', 'media.edit_metadata')
  @Patch('media/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateMediaDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.media.update(id, body, auth.user, request.ip);
  }

  @RequirePermissions('library.view', 'playback.watch')
  @Get('media/:id/playback')
  playback(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PlaybackQueryDto,
    @CurrentUser() auth: AuthContext,
  ) {
    return this.playable.playback('MEDIA_ITEM', id, auth.user, query.fileId);
  }

  @Put('media/:id/favorite')
  @HttpCode(204)
  favorite(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.media.setFlag('favorite', id, auth.user, true);
  }

  @Delete('media/:id/favorite')
  @HttpCode(204)
  unfavorite(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.media.setFlag('favorite', id, auth.user, false);
  }

  @Put('media/:id/watchlist')
  @HttpCode(204)
  watch(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.media.setFlag('watchlist', id, auth.user, true);
  }

  @Delete('media/:id/watchlist')
  @HttpCode(204)
  unwatch(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.media.setFlag('watchlist', id, auth.user, false);
  }

  @Get('episodes/:id')
  episode(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.media.episode(id, auth.user);
  }

  @RequirePermissions('library.view', 'media.edit_metadata')
  @Patch('episodes/:id')
  updateEpisode(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateEpisodeDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.media.updateEpisode(id, body, auth.user, request.ip);
  }

  @RequirePermissions('library.view', 'playback.watch')
  @Get('episodes/:id/playback')
  episodePlayback(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PlaybackQueryDto,
    @CurrentUser() auth: AuthContext,
  ) {
    return this.playable.playback('EPISODE', id, auth.user, query.fileId);
  }
}
