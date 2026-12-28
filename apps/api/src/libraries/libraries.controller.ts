import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { AuthContext } from '../core/request';
import { LibrariesService } from './libraries.service';
import {
  BatchMetadataDto,
  CreateLibraryDto,
  ItemsQueryDto,
  MoveMediaDto,
  RemoveLibraryQueryDto,
  UpdateLibraryDto,
} from './library.dto';

@ApiTags('libraries')
@ApiCookieAuth()
@RequirePermissions('library.view')
@Controller('libraries')
export class LibrariesController {
  constructor(private readonly libraries: LibrariesService) {}

  @Get()
  list(@CurrentUser() auth: AuthContext) {
    return this.libraries.list(auth.user);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.libraries.get(id, auth.user);
  }

  @Get(':id/items')
  items(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ItemsQueryDto,
    @CurrentUser() auth: AuthContext,
  ) {
    return this.libraries.items(id, query, auth.user);
  }

  // Os metadados do handler substituem os da classe, por isso library.view é repetido.
  @RequirePermissions('library.view', 'library.manage')
  @Post()
  create(@Body() body: CreateLibraryDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.libraries.create(body, auth.user, request.ip);
  }

  @RequirePermissions('library.view', 'library.manage')
  @Post('move')
  @HttpCode(200)
  move(@Body() body: MoveMediaDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.libraries.move(body, auth.user, request.ip);
  }

  // Precisa vir antes de @Patch(':id').
  @RequirePermissions('library.view', 'media.edit_metadata')
  @Patch('batch')
  editBatch(@Body() body: BatchMetadataDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.libraries.editBatch(body, auth.user, request.ip);
  }

  @RequirePermissions('library.view', 'library.manage')
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateLibraryDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.libraries.update(id, body, auth.user, request.ip);
  }

  @RequirePermissions('library.view', 'library.manage')
  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: RemoveLibraryQueryDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.libraries.remove(id, auth.user, request.ip, query.transferTo);
  }
}
