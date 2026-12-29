import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { AuthContext } from '../core/request';
import { TmdbReprocessDto, TmdbSearchQueryDto, TmdbSettingsDto } from '../tmdb/dto';
import { TvmazeLinkDto } from './dto';
import { TvmazeItemService } from './item.service';
import { TvmazeService } from './tvmaze.service';

@ApiTags('tvmaze')
@ApiCookieAuth()
@RequirePermissions('settings.manage')
@Controller('admin/tvmaze')
export class TvmazeAdminController {
  constructor(private readonly tvmaze: TvmazeService) {}

  @Get()
  settings() {
    return this.tvmaze.settings();
  }

  @Patch()
  update(@Body() body: TmdbSettingsDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.tvmaze.update({ consent: body.consent, autoEnrich: body.autoEnrich }, auth.user, request.ip);
  }

  @Post('test')
  @HttpCode(200)
  test(@CurrentUser() auth: AuthContext) {
    return this.tvmaze.test(auth.user);
  }

  @Post('reprocess')
  @HttpCode(202)
  reprocess(@Body() body: TmdbReprocessDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.tvmaze.reprocess(body, auth.user, request.ip);
  }
}

@ApiTags('tvmaze')
@ApiCookieAuth()
@RequirePermissions('library.view', 'media.edit_metadata')
@Controller()
export class TvmazeItemController {
  constructor(private readonly items: TvmazeItemService) {}

  @Get('media/:id/tvmaze/search')
  search(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: TmdbSearchQueryDto,
    @CurrentUser() auth: AuthContext,
  ) {
    return this.items.search(id, auth.user, query);
  }

  @Put('media/:id/tvmaze')
  @HttpCode(202)
  link(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: TvmazeLinkDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.items.link(id, body.tvmazeId, auth.user, request.ip);
  }

  @Delete('media/:id/tvmaze')
  @HttpCode(204)
  unlink(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.items.unlink(id, auth.user, request.ip);
  }

  @Post('media/:id/tvmaze/refresh')
  @HttpCode(202)
  refresh(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.items.refresh(id, auth.user, request.ip);
  }

  @ApiProduces('image/jpeg', 'image/png')
  @Get('metadata/tvmaze-preview/:size/:folder/:file')
  async preview(
    @Param('size') size: string,
    @Param('folder') folder: string,
    @Param('file') file: string,
    @CurrentUser() auth: AuthContext,
    @Res() response: Response,
  ) {
    const target = await this.items.preview(`${size}/${folder}/${file}`, auth.user);
    response.setHeader('Content-Type', target.endsWith('.png') ? 'image/png' : 'image/jpeg');
    response.setHeader('Cache-Control', 'private, max-age=604800');
    // `dotfiles: 'allow'`: o diretório de cache pode estar sob uma pasta oculta.
    response.sendFile(target, { dotfiles: 'allow', cacheControl: false });
  }
}
