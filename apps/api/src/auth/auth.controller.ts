import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import { AuditService } from '../core/audit.service';
import { Optional } from '../core/pagination';
import { clientMeta, type AuthContext } from '../core/request';
import { Trim } from '../core/validation';
import { AuthService } from './auth.service';
import { CurrentUser, Public } from './decorators';
import { SessionService } from './session.service';

export class LoginDto {
  @ApiProperty() @IsEmail() @MaxLength(254)
  email: string;

  @ApiProperty() @IsString() @MinLength(1) @MaxLength(128)
  password: string;

  @ApiPropertyOptional({ maxLength: 120 }) @Optional() @Trim() @IsString() @MaxLength(120)
  deviceName?: string;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { user, token, expiresAt } = await this.auth.login(body.email, body.password, {
      ...clientMeta(request),
      deviceName: body.deviceName,
    });
    this.sessions.setCookie(response, token, expiresAt);
    return { user };
  }

  @ApiCookieAuth()
  @Post('logout')
  @HttpCode(204)
  async logout(
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.sessions.revoke(auth.sessionId);
    this.sessions.clearCookie(response);
    await this.audit.record({ action: 'auth.logout', userId: auth.user.id, ip: request.ip });
  }

  @ApiCookieAuth()
  @Get('me')
  me(@CurrentUser() auth: AuthContext) {
    return { user: auth.user };
  }
}
