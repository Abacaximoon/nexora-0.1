import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  ACCENT_COLORS,
  DEFAULT_ACCENT_COLOR,
  DUPLICATE_POLICIES,
  UI_VARIANTS,
  type AccentColor,
  type DuplicatePolicy,
  type UiVariant,
} from '@nexora/shared';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import type { Request, Response } from 'express';
import { visibleLibraries } from '../core/access';
import { AuditService } from '../core/audit.service';
import { notFound } from '../core/errors';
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

export class ChangePasswordDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(128)
  currentPassword: string;

  @ApiProperty() @IsString() @MaxLength(128)
  newPassword: string;
}

/** Devolve a grafia canônica da paleta; o que estiver fora dela segue para a validação. */
const canonicalAccent = ({ value }: { value: unknown }) =>
  ACCENT_COLORS.find((color) => typeof value === 'string' && color.toLowerCase() === value.toLowerCase()) ?? value;

/** Além de uiVariant: sem nenhum campo conhecido o corpo é recusado. */
const OTHER_PREFERENCES = [
  'accentColor',
  'reduceMotion',
  'defaultLibraryId',
  'hideEmptySystemLibrary',
  'duplicatePolicy',
] as const;

export class UpdatePreferencesDto {
  @ApiPropertyOptional({ enum: UI_VARIANTS, nullable: true, description: 'null volta ao padrão do servidor.' })
  // Sem nenhum campo conhecido o corpo é recusado por aqui.
  @ValidateIf((body: UpdatePreferencesDto, value) =>
    value === undefined ? OTHER_PREFERENCES.every((field) => body[field] === undefined) : value !== null,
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

  @ApiPropertyOptional({ type: String, nullable: true, description: 'null = biblioteca de sistema.' })
  @ValidateIf((_object, value) => value !== undefined && value !== null) @IsUUID()
  defaultLibraryId?: string | null;

  @ApiPropertyOptional({ type: Boolean })
  @Optional() @IsBoolean()
  hideEmptySystemLibrary?: boolean;

  @ApiPropertyOptional({ enum: DUPLICATE_POLICIES })
  @Optional() @IsIn(DUPLICATE_POLICIES)
  duplicatePolicy?: DuplicatePolicy;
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

  /** Encerra as outras sessões da conta. */
  @ApiCookieAuth()
  @Post('password')
  @HttpCode(204)
  password(@Body() body: ChangePasswordDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.auth.changePassword(auth, body.currentPassword, body.newPassword, request.ip);
  }

  @ApiCookieAuth()
  @Get('sessions')
  ownSessions(@CurrentUser() auth: AuthContext) {
    return this.sessions.listOwn(auth);
  }

  /** Sai de todos os outros aparelhos. */
  @ApiCookieAuth()
  @Delete('sessions')
  @HttpCode(204)
  async revokeOthers(@CurrentUser() auth: AuthContext, @Req() request: Request) {
    const revoked = await this.sessions.revokeOwn(auth);
    await this.audit.record({
      action: 'auth.sessions_revoked',
      userId: auth.user.id,
      ip: request.ip,
      details: { revoked },
    });
  }

  @ApiCookieAuth()
  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeOwn(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    // Sessão de outra conta, encerrada ou atual responde igual: não revela o que existe.
    if (!(await this.sessions.revokeOwn(auth, id))) throw notFound('Sessão não encontrada.');
    await this.audit.record({
      action: 'session.revoked',
      userId: auth.user.id,
      ip: request.ip,
      targetType: 'Session',
      targetId: id,
    });
  }

  /** Cada usuário altera somente as próprias preferências. */
  @ApiCookieAuth()
  @Patch('preferences')
  async preferences(@Body() body: UpdatePreferencesDto, @CurrentUser() auth: AuthContext) {
    const { uiVariant, accentColor, reduceMotion, hideEmptySystemLibrary, duplicatePolicy } = body;
    let { defaultLibraryId } = body;
    if (defaultLibraryId) {
      const library = await this.prisma.library.findFirst({
        where: { id: defaultLibraryId, ...visibleLibraries(auth.user) },
        select: { isSystem: true },
      });
      if (!library) throw notFound('Biblioteca não encontrada.');
      if (library.isSystem) defaultLibraryId = null;
    }
    // undefined mantém o valor gravado; null grava o padrão.
    const data = {
      uiVariant,
      accentColor: accentColor === null ? DEFAULT_ACCENT_COLOR : accentColor,
      reduceMotion: reduceMotion === null ? false : reduceMotion,
      defaultLibraryId,
      hideEmptySystemLibrary,
      duplicatePolicy,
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
