import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionCode } from '@nexora/shared';
import { ENV, type AppEnv } from '../core/env';
import { AppError, forbidden, unauthorized } from '../core/errors';
import type { AuthRequest } from '../core/request';
import { IS_PUBLIC, REQUIRED_ALL, REQUIRED_ANY } from './decorators';
import { isAllowedOrigin } from './origin';
import { SESSION_COOKIE, SessionService } from './session.service';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const { origin, host } = request.headers;

    // Proteção CSRF complementar ao SameSite=Lax; vale também para login e setup.
    if (!SAFE_METHODS.has(request.method) && origin && !isAllowedOrigin(origin, host, this.env)) {
      throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Origem da requisição não permitida.');
    }

    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const token: unknown = request.cookies?.[SESSION_COOKIE];
    const auth = typeof token === 'string' && token ? await this.sessions.resolve(token) : null;
    if (!auth) throw unauthorized();
    request.auth = auth;

    const granted = new Set(auth.user.permissions);
    const all = this.reflector.getAllAndOverride<PermissionCode[]>(REQUIRED_ALL, targets) ?? [];
    const any = this.reflector.getAllAndOverride<PermissionCode[]>(REQUIRED_ANY, targets) ?? [];
    if (!all.every((code) => granted.has(code))) throw forbidden();
    if (any.length && !any.some((code) => granted.has(code))) throw forbidden();
    return true;
  }
}
