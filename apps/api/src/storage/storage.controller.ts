import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { AuthContext } from '../core/request';
import { Trim } from '../core/validation';
import { StorageService } from './storage.service';

export class StorageLocationInput {
  @ApiProperty() @Trim() @IsString() @MinLength(1) @MaxLength(80)
  name: string;

  @ApiProperty() @IsString() @MinLength(1) @MaxLength(1024)
  path: string;
}

@ApiTags('storage')
@ApiCookieAuth()
@RequirePermissions('storage.manage')
@Controller('storage')
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  @Get('available')
  available() {
    return this.storage.available();
  }

  @Get('locations')
  list() {
    return this.storage.list();
  }

  @Post('locations')
  create(@Body() body: StorageLocationInput, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.storage.create(body.name, body.path, auth.user.id, request.ip);
  }

  @Post('locations/:id/check')
  @HttpCode(200)
  check(@Param('id', ParseUUIDPipe) id: string) {
    return this.storage.check(id);
  }
}
