import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { SessionService } from '../auth/session.service';
import { AuditService } from '../core/audit.service';
import { conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import type { AuthContext } from '../core/request';
import { assertWithinActor } from './access-rules';

function positive(value: string | undefined, fallback: number, max: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
}

@ApiTags('admin')
@ApiCookieAuth()
@Controller('admin')
export class SessionsAdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  @RequirePermissions('session.manage')
  @Get('sessions')
  async list(@CurrentUser() auth: AuthContext) {
    const rows = await this.prisma.session.findMany({
      where: { revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        lastSeenAt: true,
        expiresAt: true,
        user: { select: { id: true, name: true, email: true } },
        device: { select: { name: true } },
      },
      orderBy: { lastSeenAt: 'desc' },
      take: 500,
    });
    return rows.map(({ device, user, ...row }) => ({
      ...row,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      deviceName: device?.name ?? null,
      current: row.id === auth.sessionId,
    }));
  }

  @RequirePermissions('session.manage')
  @Delete('sessions/:id')
  @HttpCode(204)
  async revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    if (id === auth.sessionId) {
      throw conflict('CANNOT_REVOKE_CURRENT_SESSION', 'Use o logout para encerrar a sessão atual.');
    }
    const session = await this.prisma.session.findUnique({
      where: { id },
      select: { user: { select: { role: { select: { permissions: { select: { permission: true } } } } } } },
    });
    if (!session) throw notFound('Sessão não encontrada.');
    assertWithinActor(auth.user, session.user.role.permissions.map((entry) => entry.permission.code));
    await this.sessions.revoke(id);
    await this.audit.record({
      action: 'session.revoked',
      userId: auth.user.id,
      ip: request.ip,
      targetType: 'Session',
      targetId: id,
    });
  }

  @RequirePermissions('logs.view')
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @Get('audit-logs')
  async auditLogs(@Query('page') pageRaw?: string, @Query('limit') limitRaw?: string) {
    const page = positive(pageRaw, 1, 100_000);
    const limit = positive(limitRaw, 50, 200);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count(),
      this.prisma.auditLog.findMany({
        include: { user: { select: { name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    const items = rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      userName: row.user?.name ?? null,
      action: row.action,
      entityType: row.targetType,
      entityId: row.targetId,
      ipAddress: row.ipAddress,
      metadata: row.details,
      createdAt: row.createdAt,
    }));
    return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
  }
}
