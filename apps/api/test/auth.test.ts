import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { assertWithinActor } from '../src/admin/access-rules';
import { AuthGuard } from '../src/auth/auth.guard';
import { AuthService, lockDuration } from '../src/auth/auth.service';
import { Public, RequireAnyPermission, RequirePermissions } from '../src/auth/decorators';
import { assertStrongPassword, hashPassword, Semaphore, verifyPassword } from '../src/auth/password';
import { RateLimiter } from '../src/auth/rate-limit';
import { hashToken, SessionService } from '../src/auth/session.service';

const env = { publicUrl: 'https://nexora.lan', corsOrigins: ['http://localhost:5173'], sessionTtlDays: 30 };

class Routes {
  @Public() open() {}
  @RequirePermissions('user.manage') users() {}
  @RequireAnyPermission('role.manage', 'library.manage') roles() {}
  plain() {}
}

function context(handler: keyof Routes, request: object): ExecutionContext {
  return {
    getHandler: () => Routes.prototype[handler],
    getClass: () => Routes,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function guard(permissions: string[] | null) {
  const sessions = {
    tokenFrom: (cookies: Record<string, unknown>) => new SessionService({} as never, env as never).tokenFrom(cookies),
    resolve: vi.fn(async () => (permissions ? { sessionId: 's', user: { permissions } } : null)),
  };
  return new AuthGuard(new Reflector(), sessions as never, env as never);
}

const request = (extra: object = {}) => ({
  method: 'GET',
  headers: { host: 'nexora:8585' },
  cookies: { nexora_session: 'token' }, // nome antigo, que precisa continuar valendo
  ...extra,
});

describe('cookie de sessão', () => {
  const read = (cookieSecure: boolean, cookies: Record<string, unknown>) =>
    new SessionService({} as never, { cookieSecure } as never).tokenFrom(cookies);

  it('cada modo lê o próprio cookie, nunca o do outro', () => {
    const both = { nexora_session_http: 'a', nexora_session_https: 'b' };
    expect(read(false, both)).toBe('a');
    expect(read(true, both)).toBe('b');
    expect(read(true, { nexora_session_http: 'a' })).toBeNull();
  });

  it('o nome antigo vale só quando falta o atual', () => {
    expect(read(false, { nexora_session: 'velho' })).toBe('velho');
    expect(read(false, { nexora_session: 'velho', nexora_session_http: 'novo' })).toBe('novo');
    expect(read(false, {})).toBeNull();
  });
});

describe('AuthGuard', () => {
  it('libera rota pública sem sessão', async () => {
    await expect(guard(null).canActivate(context('open', request({ cookies: {} })))).resolves.toBe(true);
  });

  it('exige sessão válida', async () => {
    await expect(guard(null).canActivate(context('plain', request()))).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('verifica todas as permissões e "qualquer uma"', async () => {
    await expect(guard(['library.view']).canActivate(context('users', request()))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(guard(['user.manage']).canActivate(context('users', request()))).resolves.toBe(true);
    await expect(guard(['library.manage']).canActivate(context('roles', request()))).resolves.toBe(true);
    await expect(guard([]).canActivate(context('roles', request()))).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it.each([
    ['http://nexora:8585', true],
    ['https://nexora.lan', true],
    ['http://localhost:5173', true],
    ['http://evil.example', false],
    ['null', false],
  ])('valida Origin %s em métodos mutantes, inclusive em rota pública', async (origin, allowed) => {
    const run = guard([]).canActivate(
      context('open', request({ method: 'POST', headers: { host: 'nexora:8585', origin } })),
    );
    if (allowed) await expect(run).resolves.toBe(true);
    else await expect(run).rejects.toMatchObject({ code: 'ORIGIN_NOT_ALLOWED' });
  });
});

describe('sessões', () => {
  const base = {
    id: 's',
    revokedAt: null,
    expiresAt: new Date(Date.now() + 1000),
    lastSeenAt: new Date(),
    user: { id: 'u', isActive: true, role: { id: 'r', name: 'User', permissions: [] }, preference: null },
  };
  const service = (session: object) =>
    new SessionService(
      { session: { findUnique: async () => session }, serverSetting: { findUnique: async () => null } } as never,
      env as never,
    );

  it('grava apenas o hash do token', async () => {
    const create = vi.fn();
    const sessions = new SessionService({ session: { create } } as never, env as never);
    const { token } = await sessions.create('u', { ip: null, userAgent: null });
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    const stored = create.mock.calls[0]![0].data;
    expect(stored.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(stored)).not.toContain(token);
  });

  it.each([
    ['revogada', { revokedAt: new Date() }],
    ['expirada', { expiresAt: new Date(Date.now() - 1) }],
    ['de conta inativa', { user: { ...base.user, isActive: false } }],
  ])('recusa sessão %s', async (_label, override) => {
    await expect(service({ ...base, ...override }).resolve('t')).resolves.toBeNull();
  });

  it('aceita sessão válida', async () => {
    await expect(service(base).resolve('t')).resolves.toMatchObject({ sessionId: 's' });
  });
});

describe('login', () => {
  async function setup(user: Record<string, unknown> | null, knownAddress = false) {
    const update = vi.fn(async () => ({ failedLoginAttempts: 5 }));
    const create = vi.fn(async () => ({ token: 't', expiresAt: new Date() }));
    const auth = new AuthService(
      {
        user: { findUnique: async () => user, update },
        session: { findFirst: async () => (knownAddress ? { id: 's' } : null) },
        serverSetting: { findUnique: async () => null },
      } as never,
      { create } as never,
      { record: vi.fn() } as never,
    );
    return { auth, update, create };
  }
  const meta = { ip: '10.0.0.1', userAgent: null };
  const account = async (override: object = {}) => ({
    id: 'u',
    passwordHash: await hashPassword('senha-correta-1'),
    isActive: true,
    lockedUntil: null,
    role: { id: 'r', name: 'User', permissions: [] },
    preference: null,
    ...override,
  });

  it('usa a mesma resposta para e-mail inexistente, senha errada e conta bloqueada', async () => {
    const cases = [
      await setup(null),
      await setup(await account()),
      await setup(await account({ lockedUntil: new Date(Date.now() + 60_000) })),
    ];
    for (const [index, { auth, create }] of cases.entries()) {
      const password = index === 2 ? 'senha-correta-1' : 'errada-123456';
      await expect(auth.login('a@b.co', password, meta)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
      expect(create).not.toHaveBeenCalled();
    }
  });

  it('bloqueia a conta ao atingir o limite', async () => {
    const { auth, update } = await setup(await account());
    await expect(auth.login('a@b.co', 'errada-123456', meta)).rejects.toThrow();
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ lockedUntil: expect.any(Date) }) }),
    );
  });

  it('erros de terceiros não deixam o dono de fora: endereço conhecido entra com a senha certa', async () => {
    const locked = await account({ lockedUntil: new Date(Date.now() + 60_000) });
    const { auth, create } = await setup(locked, true);
    await expect(auth.login('a@b.co', 'errada-123456', meta)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(create).not.toHaveBeenCalled();
    await expect(auth.login('a@b.co', 'senha-correta-1', meta)).resolves.toMatchObject({ token: 't' });
  });

  it('limita tentativas por IP', async () => {
    const { auth } = await setup(null);
    for (let i = 0; i < 20; i += 1) await expect(auth.login('a@b.co', 'x', meta)).rejects.toThrow();
    await expect(auth.login('a@b.co', 'x', meta)).rejects.toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
  }, 30_000);
});

describe('troca da própria senha', () => {
  const auth = { sessionId: 'atual', user: { id: 'u' } } as never;
  async function setup() {
    const passwordHash = await hashPassword('senha-correta-1');
    const update = vi.fn();
    const updateMany = vi.fn();
    const record = vi.fn();
    const service = new AuthService(
      {
        user: { findUniqueOrThrow: async () => ({ passwordHash }), update },
        session: { updateMany },
        $transaction: async () => [],
      } as never,
      {} as never,
      { record } as never,
    );
    return { service, update, updateMany, record };
  }

  it('grava a nova senha, encerra as outras sessões e mantém a atual', async () => {
    const { service, update, updateMany, record } = await setup();
    await service.changePassword(auth, 'senha-correta-1', 'senha-nova-22', '10.0.0.1');
    const { passwordHash } = update.mock.calls[0]![0].data;
    await expect(verifyPassword(passwordHash, 'senha-nova-22')).resolves.toBe(true);
    expect(updateMany.mock.calls[0]![0].where).toEqual({ userId: 'u', revokedAt: null, id: { not: 'atual' } });
    expect(JSON.stringify(record.mock.calls)).not.toContain('senha');
  });

  it('recusa senha atual errada, senha fraca, repetida e tentativas demais', async () => {
    const { service, update } = await setup();
    const change = (current: string, next: string) => service.changePassword(auth, current, next);
    await expect(change('errada-123456', 'senha-nova-22')).rejects.toMatchObject({ code: 'CURRENT_PASSWORD_INVALID' });
    await expect(change('senha-correta-1', 'curta')).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });
    await expect(change('senha-correta-1', 'senha-correta-1')).rejects.toMatchObject({ code: 'PASSWORD_UNCHANGED' });
    for (let i = 0; i < 7; i += 1) await expect(change('errada-123456', 'senha-nova-22')).rejects.toThrow();
    await expect(change('senha-correta-1', 'senha-nova-22')).rejects.toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
    expect(update).not.toHaveBeenCalled();
  }, 30_000);
});

describe('sessões da própria conta', () => {
  it('nunca encerra a atual nem as de outra conta', async () => {
    const updateMany = vi.fn(async () => ({ count: 0 }));
    const sessions = new SessionService({ session: { updateMany } } as never, env as never);
    const auth = { sessionId: 'atual', user: { id: 'u' } } as never;
    await sessions.revokeOwn(auth, 'atual');
    await sessions.revokeOwn(auth);
    const wheres = updateMany.mock.calls.map(([args]: unknown[]) => (args as { where: object }).where);
    expect(wheres).toEqual([
      { AND: [{ id: { not: 'atual' } }, { id: 'atual' }], userId: 'u', revokedAt: null },
      { AND: [{ id: { not: 'atual' } }, {}], userId: 'u', revokedAt: null },
    ]);
  });
});

describe('senha e limites', () => {
  it('bloqueia progressivamente sem zerar o contador', () => {
    const minutes = [4, 5, 7, 8, 10, 11, 50].map((failures) => lockDuration(failures) / 60_000);
    expect(minutes).toEqual([0, 1, 1, 5, 5, 15, 15]);
  });

  it('limita hashes simultâneos, inclusive quando um falha', async () => {
    const semaphore = new Semaphore(2);
    let active = 0;
    let peak = 0;
    const task = (fail: boolean) =>
      semaphore.run(async () => {
        peak = Math.max(peak, (active += 1));
        await new Promise((done) => setTimeout(done, 5));
        active -= 1;
        if (fail) throw new Error('x');
      });
    const results = await Promise.allSettled([true, false, false, true, false, false].map(task));
    expect(peak).toBe(2);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(4);
    await expect(task(false)).resolves.toBeUndefined();
  });

  it('usa Argon2id e valida força', async () => {
    const hash = await hashPassword('frase longa 42');
    expect(hash).toMatch(/^\$argon2id\$/);
    await expect(verifyPassword(hash, 'frase longa 42')).resolves.toBe(true);
    await expect(verifyPassword(hash, 'outra')).resolves.toBe(false);
    await expect(verifyPassword('invalido', 'x')).resolves.toBe(false);
    expect(() => assertStrongPassword('123')).toThrow();
  });

  it('renova a janela do limitador', () => {
    let now = 0;
    const limiter = new RateLimiter(1, 100, () => now);
    expect(limiter.hit('a')).toBe(true);
    expect(limiter.hit('a')).toBe(false);
    now = 101;
    expect(limiter.hit('a')).toBe(true);
  });

  it('impede escalar privilégios', () => {
    const actor = { role: { id: 'r', name: 'Custom' }, permissions: ['user.manage'] } as never;
    expect(() => assertWithinActor(actor, ['user.manage'])).not.toThrow();
    expect(() => assertWithinActor(actor, ['backup.manage'])).toThrow();
  });
});
