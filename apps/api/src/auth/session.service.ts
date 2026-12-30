import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@nexora/database';
import type { CookieOptions, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { ENV, type AppEnv } from '../core/env';
import { PrismaService } from '../core/prisma.service';
import type { AuthContext, ClientMeta } from '../core/request';
import { loadSessionUser, userWithAccess } from './session-user';

export const SESSION_COOKIE = 'nexora_session';
const TOUCH_INTERVAL_MS = 60_000;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  async create(
    userId: string,
    meta: ClientMeta,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.env.sessionTtlDays * 86_400_000);
    const deviceId = meta.deviceName ? await this.device(userId, meta.deviceName, db) : undefined;
    await db.session.create({
      data: {
        userId,
        deviceId,
        tokenHash: hashToken(token),
        expiresAt,
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      },
    });
    return { token, expiresAt };
  }

  /** Um registro por nome e usuário, reaproveitado a cada login. */
  private async device(userId: string, name: string, db: Prisma.TransactionClient): Promise<string> {
    const known = await db.device.findFirst({ where: { userId, name }, select: { id: true } });
    if (!known) return (await db.device.create({ data: { userId, name }, select: { id: true } })).id;
    await db.device.update({ where: { id: known.id }, data: { lastSeenAt: new Date() } });
    return known.id;
  }

  async resolve(token: string): Promise<AuthContext | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: userWithAccess } },
    });
    const now = Date.now();
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now || !session.user.isActive) {
      return null;
    }
    if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.prisma.session.updateMany({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } });
    }
    return { sessionId: session.id, user: await loadSessionUser(this.prisma, session.user) };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Sessões ativas da própria conta, da mais recente para a mais antiga. */
  async listOwn(auth: AuthContext) {
    const rows = await this.prisma.session.findMany({
      where: { userId: auth.user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        lastSeenAt: true,
        device: { select: { name: true } },
      },
      orderBy: { lastSeenAt: 'desc' },
      take: 100,
    });
    return rows.map(({ device, ...row }) => ({
      ...row,
      deviceName: device?.name ?? null,
      current: row.id === auth.sessionId,
    }));
  }

  /** Encerra sessões da própria conta, nunca a atual. Sem id, todas as outras. */
  async revokeOwn(auth: AuthContext, id?: string): Promise<number> {
    const { count } = await this.prisma.session.updateMany({
      where: { AND: [{ id: { not: auth.sessionId } }, id ? { id } : {}], userId: auth.user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count;
  }

  setCookie(response: Response, token: string, expiresAt: Date): void {
    response.cookie(SESSION_COOKIE, token, { ...this.cookieOptions(), expires: expiresAt });
  }

  clearCookie(response: Response): void {
    response.clearCookie(SESSION_COOKIE, this.cookieOptions());
  }

  private cookieOptions(): CookieOptions {
    return { httpOnly: true, sameSite: 'lax', path: '/', secure: this.env.cookieSecure };
  }
}
