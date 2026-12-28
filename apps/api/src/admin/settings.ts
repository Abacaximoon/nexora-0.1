import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { UI_VARIANTS, type UiVariant } from '@nexora/shared';
import { IsIn } from 'class-validator';
import type { Request } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { defaultUiVariant, UI_DEFAULT_KEY } from '../auth/session-user';
import { AuditService } from '../core/audit.service';
import { PrismaService } from '../core/prisma.service';
import type { AuthContext } from '../core/request';

export class UiSettingsDto {
  @ApiProperty({ enum: UI_VARIANTS }) @IsIn(UI_VARIANTS)
  defaultUiVariant: UiVariant;
}

@ApiTags('admin')
@ApiCookieAuth()
@RequirePermissions('settings.manage')
@Controller('admin/settings')
export class SettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get('ui')
  async ui() {
    return { defaultUiVariant: await defaultUiVariant(this.prisma) };
  }

  @Patch('ui')
  async updateUi(@Body() body: UiSettingsDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    const value = body.defaultUiVariant;
    await this.prisma.serverSetting.upsert({
      where: { key: UI_DEFAULT_KEY },
      create: { key: UI_DEFAULT_KEY, value },
      update: { value },
    });
    await this.audit.record({
      action: 'settings.ui_updated',
      userId: auth.user.id,
      ip: request.ip,
      details: { defaultUiVariant: value },
    });
    return { defaultUiVariant: value };
  }
}
