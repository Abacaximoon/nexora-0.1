import { Injectable } from '@nestjs/common';
import type { SessionUser } from '@nexora/shared';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../core/audit.service';
import { AppError, badRequest } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import type { AuthContext, ClientMeta } from '../core/request';
import { assertStrongPassword, hashPassword, verifyPassword } from './password';
import { RateLimiter } from './rate-limit';
import { loadSessionUser, userWithAccess } from './session-user';
import { SessionService } from './session.service';

/** Bloqueio progressivo; o contador só zera com um login bem-sucedido. */
export const LOCK_STEPS = [
  { failures: 11, ms: 15 * 60_000 },
  { failures: 8, ms: 5 * 60_000 },
  { failures: 5, ms: 60_000 },
];
const IP_WINDOW_MS = 15 * 60_000;

export const lockDuration = (failures: number) =>
  LOCK_STEPS.find((step) => failures >= step.failures)?.ms ?? 0;

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha inválidos.');

@Injectable()
export class AuthService {
  private readonly ipLimiter = new RateLimiter(20, IP_WINDOW_MS);
  private readonly passwordLimiter = new RateLimiter(10, IP_WINDOW_MS);
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async login(
    email: string,
    password: string,
    meta: ClientMeta,
  ): Promise<{ user: SessionUser; token: string; expiresAt: Date }> {
    const ipKey = meta.ip ?? 'unknown';
    if (!this.ipLimiter.hit(ipKey)) {
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Muitas tentativas. Aguarde alguns minutos.');
    }

    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: userWithAccess,
    });
    // Sempre verifica um hash para o tempo de resposta não revelar se a conta existe.
    this.dummyHash ??= hashPassword(randomBytes(24).toString('hex'));
    const valid = await verifyPassword(user?.passwordHash ?? (await this.dummyHash), password);
    let locked = Boolean(user?.lockedUntil && user.lockedUntil.getTime() > Date.now());
    // Errar a senha de outra pessoa não pode deixá-la de fora: com a senha certa, um endereço que
    // já entrou nesta conta passa pelo bloqueio. O limite por IP continua valendo.
    if (locked && valid && user && meta.ip) locked = !(await this.knownAddress(user.id, meta.ip));

    // Conta bloqueada ou inativa responde igual a credencial errada.
    if (!user || !valid || locked || !user.isActive) {
      if (user && !valid && !locked) await this.registerFailure(user.id);
      await this.audit.record({ action: 'auth.login_failed', userId: user?.id, ip: meta.ip });
      throw invalidCredentials();
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    this.ipLimiter.refund(ipKey);
    const session = await this.sessions.create(user.id, meta);
    await this.audit.record({ action: 'auth.login', userId: user.id, ip: meta.ip });
    return { user: await loadSessionUser(this.prisma, user), ...session };
  }

  private async knownAddress(userId: string, ipAddress: string): Promise<boolean> {
    return Boolean(await this.prisma.session.findFirst({ where: { userId, ipAddress }, select: { id: true } }));
  }

  /** Troca a própria senha e encerra as outras sessões; a atual continua. */
  async changePassword(auth: AuthContext, current: string, next: string, ip?: string): Promise<void> {
    const { id } = auth.user;
    if (!this.passwordLimiter.hit(id)) {
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Muitas tentativas. Aguarde alguns minutos.');
    }
    assertStrongPassword(next);
    const { passwordHash } = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { passwordHash: true } });
    if (!(await verifyPassword(passwordHash, current))) {
      throw badRequest('CURRENT_PASSWORD_INVALID', 'A senha atual está incorreta.');
    }
    if (current === next) throw badRequest('PASSWORD_UNCHANGED', 'A nova senha precisa ser diferente da atual.');
    const updated = await hashPassword(next);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id },
        data: { passwordHash: updated, failedLoginAttempts: 0, lockedUntil: null },
      }),
      this.prisma.session.updateMany({
        where: { userId: id, revokedAt: null, id: { not: auth.sessionId } },
        data: { revokedAt: new Date() },
      }),
    ]);
    this.passwordLimiter.refund(id);
    await this.audit.record({ action: 'auth.password_changed', userId: id, ip });
  }

  private async registerFailure(userId: string): Promise<void> {
    const { failedLoginAttempts } = await this.prisma.user.update({
      where: { id: userId },
      data: { failedLoginAttempts: { increment: 1 } },
      select: { failedLoginAttempts: true },
    });
    const duration = lockDuration(failedLoginAttempts);
    if (duration) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { lockedUntil: new Date(Date.now() + duration) },
      });
    }
  }
}
