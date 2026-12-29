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
import {
  TmdbCredentialDto,
  TmdbLinkDto,
  TmdbReprocessDto,
  TmdbSearchQueryDto,
  TmdbSettingsDto,
} from './dto';
import { TmdbItemService } from './item.service';
import { TmdbService } from './tmdb.service';

@ApiTags('tmdb')
@ApiCookieAuth()
@RequirePermissions('settings.manage')
@Controller('admin/tmdb')
export class TmdbAdminController {
  constructor(private readonly tmdb: TmdbService) {}

  @Get()
  settings() {
    return this.tmdb.settings();
  }

  @Patch()
  update(@Body() body: TmdbSettingsDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.tmdb.update({ consent: body.consent, autoEnrich: body.autoEnrich }, auth.user, request.ip);
  }

  @Put('credential')
  saveCredential(@Body() body: TmdbCredentialDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.tmdb.saveCredential(body.credential, auth.user, request.ip);
  }

  @Delete('credential')
  removeCredential(@CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.tmdb.removeCredential(auth.user, request.ip);
  }

  @Post('test')
  @HttpCode(200)
  test(@CurrentUser() auth: AuthContext) {
    return this.tmdb.test(auth.user);
  }

  @Post('reprocess')
  @HttpCode(202)
  reprocess(@Body() body: TmdbReprocessDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.tmdb.reprocess(body, auth.user, request.ip);
  }
}

@ApiTags('tmdb')
@ApiCookieAuth()
@RequirePermissions('library.view', 'media.edit_metadata')
@Controller()
export class TmdbItemController {
  constructor(private readonly items: TmdbItemService) {}

  @Get('media/:id/tmdb/search')
  search(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: TmdbSearchQueryDto,
    @CurrentUser() auth: AuthContext,
  ) {
    return this.items.search(id, auth.user, query);
  }

  @Put('media/:id/tmdb')
  @HttpCode(202)
  link(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: TmdbLinkDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.items.link(id, body, auth.user, request.ip);
  }

  @Delete('media/:id/tmdb')
  @HttpCode(204)
  unlink(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.items.unlink(id, auth.user, request.ip);
  }

  @Post('media/:id/tmdb/refresh')
  @HttpCode(202)
  refresh(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.items.refresh(id, auth.user, request.ip);
  }

  @ApiProduces('image/jpeg')
  @Get('metadata/preview/:file')
  async preview(@Param('file') file: string, @CurrentUser() auth: AuthContext, @Res() response: Response) {
    const target = await this.items.preview(file, auth.user);
    response.setHeader('Content-Type', 'image/jpeg');
    response.setHeader('Cache-Control', 'private, max-age=604800');
    // `dotfiles: 'allow'`: o diretório de cache pode estar sob uma pasta oculta.
    response.sendFile(target, { dotfiles: 'allow', cacheControl: false });
  }
}
