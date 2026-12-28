import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { AuthContext } from '../core/request';
import { CommitInboxDto, InboxQueryDto, UpdateInboxDto } from './inbox.dto';
import { InboxService } from './inbox.service';

@ApiTags('inbox')
@ApiCookieAuth()
@RequirePermissions('library.view')
@Controller('inbox')
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get()
  list(@Query() query: InboxQueryDto, @CurrentUser() auth: AuthContext) {
    return this.inbox.list(query, auth.user);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.inbox.get(id, auth.user);
  }

  @Get(':id/stream')
  stream(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return this.inbox.stream(id, auth.user, request, response);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateInboxDto,
    @CurrentUser() auth: AuthContext,
  ) {
    return this.inbox.update(id, body.suggestion, auth.user);
  }

  @Post(':id/reprocess')
  @HttpCode(202)
  reprocess(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.inbox.reprocess(id, auth.user);
  }

  @Post(':id/commit')
  @HttpCode(200)
  commit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CommitInboxDto,
    @CurrentUser() auth: AuthContext,
  ) {
    return this.inbox.commit(id, body, auth.user);
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.inbox.restore(id, auth.user);
  }

  @Post(':id/ignore')
  @HttpCode(204)
  ignore(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.inbox.ignore(id, auth.user);
  }
}
