import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@nexora/database';
import type { CookieOptions, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { ENV, type AppEnv } from '../core/env';
import { PrismaService } from '../core/prisma.service';
import type { AuthContext, ClientMeta } from '../core/request';
import { loadSessionUser, userWithAccess } from './session-user';

// Um nome por protocolo: o navegador não deixa o HTTP substituir um cookie "Secure" de mesmo nome,
// então quem usasse HTTPS e voltasse ao HTTP entraria e seria mandado de volta ao login.
export const SESSION_COOKIE = 'nexora_session_http';
export const SECURE_SESSION_COOKIE = 'nexora_session_https';
/** Nome usado até a 0.4.0-beta.1: ainda é lido, para ninguém precisar entrar de novo. */
const LEGACY_SESSION_COOKIE = 'nexora_session';
const COOKIE_NAMES = [SESSION_COOKIE, SECURE_SESSION_COOKIE, LEGACY_SESSION_COOKIE];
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

  private cookieName(): string {
    return this.env.cookieSecure ? SECURE_SESSION_COOKIE : SESSION_COOKIE;
  }

  /**
   * Só o cookie do modo em que o servidor roda (e o nome antigo): o HTTP comum também chega por
   * HTTPS e não pode valer no lugar de um login mais novo, talvez de outra conta.
   */
  tokenFrom(cookies: Record<string, unknown> | undefined): string | null {
    const value = cookies?.[this.cookieName()] ?? cookies?.[LEGACY_SESSION_COOKIE];
    return typeof value === 'string' && value !== '' ? value : null;
  }

  setCookie(response: Response, token: string, expiresAt: Date): void {
    response.cookie(this.cookieName(), token, { ...this.cookieOptions(), expires: expiresAt });
  }

  clearCookie(response: Response): void {
    for (const name of COOKIE_NAMES) response.clearCookie(name, this.cookieOptions());
  }

  private cookieOptions(): CookieOptions {
    return { httpOnly: true, sameSite: 'lax', path: '/', secure: this.env.cookieSecure };
  }
}
