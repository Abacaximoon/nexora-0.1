import { Body, Controller, Get, HttpCode, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  ACCENT_COLORS,
  DEFAULT_ACCENT_COLOR,
  UI_VARIANTS,
  type AccentColor,
  type UiVariant,
} from '@nexora/shared';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';
import type { Request, Response } from 'express';
import { AuditService } from '../core/audit.service';
import { Optional } from '../core/pagination';
import { PrismaService } from '../core/prisma.service';
import { clientMeta, type AuthContext } from '../core/request';
import { Trim } from '../core/validation';
import { AuthService } from './auth.service';
import { CurrentUser, Public } from './decorators';
import { defaultUiVariant, toPreferences } from './session-user';
import { SessionService } from './session.service';

export class LoginDto {
  @ApiProperty() @IsEmail() @MaxLength(254)
  email: string;

  @ApiProperty() @IsString() @MinLength(1) @MaxLength(128)
  password: string;

  @ApiPropertyOptional({ maxLength: 120 }) @Optional() @Trim() @IsString() @MaxLength(120)
  deviceName?: string;
}

/** Devolve a grafia canônica da paleta; o que estiver fora dela segue para a validação. */
const canonicalAccent = ({ value }: { value: unknown }) =>
  ACCENT_COLORS.find((color) => typeof value === 'string' && color.toLowerCase() === value.toLowerCase()) ?? value;

export class UpdatePreferencesDto {
  @ApiPropertyOptional({ enum: UI_VARIANTS, nullable: true, description: 'null volta ao padrão do servidor.' })
  // Sem nenhum campo conhecido o corpo é recusado por aqui.
  @ValidateIf((body: UpdatePreferencesDto, value) =>
    value === undefined ? body.accentColor === undefined && body.reduceMotion === undefined : value !== null,
  )
  @IsIn(UI_VARIANTS, { message: 'uiVariant inválido ou nenhuma preferência informada' })
  uiVariant?: UiVariant | null;

  @ApiPropertyOptional({ enum: ACCENT_COLORS, nullable: true, description: 'null volta ao padrão.' })
  @Transform(canonicalAccent)
  @ValidateIf((_object, value) => value !== undefined && value !== null) @IsIn(ACCENT_COLORS)
  accentColor?: AccentColor | null;

  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'null volta ao padrão (false).' })
  @ValidateIf((_object, value) => value !== undefined && value !== null) @IsBoolean()
  reduceMotion?: boolean | null;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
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

  /** Cada usuário altera somente as próprias preferências. */
  @ApiCookieAuth()
  @Patch('preferences')
  async preferences(@Body() body: UpdatePreferencesDto, @CurrentUser() auth: AuthContext) {
    const { uiVariant, accentColor, reduceMotion } = body;
    // undefined mantém o valor gravado; null grava o padrão.
    const data = {
      uiVariant,
      accentColor: accentColor === null ? DEFAULT_ACCENT_COLOR : accentColor,
      reduceMotion: reduceMotion === null ? false : reduceMotion,
    };
    const row = await this.prisma.userPreference.upsert({
      where: { userId: auth.user.id },
      create: { userId: auth.user.id, ...data },
      update: data,
    });
    const preferences = toPreferences(row, row.uiVariant ?? (await defaultUiVariant(this.prisma)));
    return { user: { ...auth.user, preferences } };
  }
}
