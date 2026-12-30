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
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { notFound } from '../core/errors';
import type { AuthContext } from '../core/request';
import {
  DeleteEngineImageDto,
  EngineGroupingDto,
  EngineIdentifyDto,
  EngineReprocessDto,
  EngineRestoreDto,
  EngineSearchQueryDto,
  RegenerateThumbnailsDto,
  UpdateEngineSettingsDto,
} from './dto';
import { MetadataService } from './service';

@ApiTags('metadata')
@ApiCookieAuth()
@RequirePermissions('settings.manage')
@Controller('admin/metadata')
export class MetadataAdminController {
  constructor(private readonly metadata: MetadataService) {}

  @Get()
  dashboard() {
    return this.metadata.dashboard();
  }

  @Patch()
  update(@Body() body: UpdateEngineSettingsDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.metadata.updateSettings(body, auth.user, request.ip);
  }

  @Post('test')
  @HttpCode(200)
  test(@CurrentUser() auth: AuthContext) {
    return this.metadata.test(auth.user);
  }

  @Post('reprocess')
  @HttpCode(202)
  reprocess(@Body() body: EngineReprocessDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.metadata.reprocess(body, auth.user, request.ip);
  }
}

@ApiTags('metadata')
@ApiCookieAuth()
@RequirePermissions('library.view', 'media.edit_metadata')
@Controller()
export class MetadataItemController {
  constructor(private readonly metadata: MetadataService) {}

  @Get('media/:id/metadata')
  state(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.metadata.itemMetadata(id, auth.user);
  }

  @Get('media/:id/metadata/search')
  search(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: EngineSearchQueryDto,
    @CurrentUser() auth: AuthContext,
  ) {
    return this.metadata.search(id, auth.user, query);
  }

  @Post('media/:id/metadata/identify')
  @HttpCode(202)
  identify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EngineIdentifyDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.metadata.identify(id, auth.user, body, request.ip);
  }

  @Post('media/:id/metadata/refresh')
  @HttpCode(202)
  refresh(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.metadata.refresh(id, auth.user, request.ip);
  }

  @Post('media/:id/metadata/grouping')
  @HttpCode(202)
  grouping(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EngineGroupingDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.metadata.grouping(id, body.grouping, auth.user, request.ip);
  }

  @Delete('media/:id/metadata')
  @HttpCode(204)
  unlink(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.metadata.unlink(id, auth.user, request.ip);
  }

  @Delete('media/:id/metadata/images')
  removeImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: DeleteEngineImageDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.metadata.removeImage(id, body, auth.user, request.ip);
  }

  @Post('media/:id/metadata/restore')
  @HttpCode(200)
  restore(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EngineRestoreDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.metadata.restore(id, body.historyId, auth.user, request.ip);
  }

  @Post('media/:id/thumbnails/regenerate')
  @HttpCode(200)
  regenerate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RegenerateThumbnailsDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.metadata.regenerateThumbnails(id, body, auth.user, request.ip);
  }

  @ApiProduces('image/jpeg', 'image/png')
  @Get('metadata/engine-preview/:provider/:file')
  async preview(
    @Param('provider') provider: string,
    @Param('file') file: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const target = await this.metadata.previewFile(provider, file);
    // Aberto antes dos cabeçalhos: a limpeza pode apagar o arquivo a qualquer momento.
    const handle = await open(target, 'r').catch(() => null);
    if (!handle) throw notFound('Imagem não encontrada.');
    try {
      const info = await handle.stat();
      response.setHeader('Content-Type', target.endsWith('.png') ? 'image/png' : 'image/jpeg');
      response.setHeader('Content-Length', info.size);
      response.setHeader('Cache-Control', 'private, max-age=604800, immutable');
      if (request.method === 'HEAD') {
        response.end();
        return;
      }
      try {
        await pipeline(handle.createReadStream(), response);
      } catch {
        response.destroy();
      }
    } finally {
      await handle.close();
    }
  }
}
