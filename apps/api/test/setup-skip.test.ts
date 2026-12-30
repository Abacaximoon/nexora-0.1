import 'reflect-metadata';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC } from '../src/auth/decorators';
import { verifyPassword } from '../src/auth/password';
import { hashToken, SESSION_COOKIE, SessionService } from '../src/auth/session.service';
import { SetupCode } from '../src/setup/setup-code';
import { SetupController } from '../src/setup/setup.controller';
import { SetupService } from '../src/setup/setup.service';
import { StorageService } from '../src/storage/storage.service';

type Row = Record<string, unknown>;

interface State {
  settings: Row[];
  users: Row[];
  libraries: Row[];
  folders: Row[];
  locations: Row[];
  sessions: Row[];
  audits: Row[];
}

const empty = (): State => ({
  settings: [],
  users: [],
  libraries: [],
  folders: [],
  locations: [],
  sessions: [],
  audits: [],
});
const copy = (state: State) =>
  Object.fromEntries(Object.entries(state).map(([key, rows]) => [key, [...(rows as Row[])]])) as unknown as State;

/** Banco em memória: a transação é serializada (como o advisory lock) e só grava no sucesso. */
function fakeDatabase() {
  let state = empty();
  let queue: Promise<unknown> = Promise.resolve();
  const locks: string[] = [];
  const failSession = { value: false };

  const client = (read: () => State) => {
    const insert = (table: keyof State, data: Row) => {
      const row = { id: `${table}-${read()[table].length + 1}`, ...data };
      read()[table].push(row);
      return row;
    };
    return {
      serverSetting: {
        findUnique: async ({ where }: { where: { key: string } }) =>
          read().settings.find((row) => row.key === where.key) ?? null,
        findMany: async () => read().settings,
        createMany: async ({ data }: { data: Row[] }) => void read().settings.push(...data),
      },
      user: {
        count: async () => read().users.length,
        create: async ({ data }: { data: Row }) => ({
          ...insert('users', data),
          role: { id: 'r', name: 'Administrator', permissions: [{ permission: { code: 'media.upload' } }] },
          preference: (data.preference as { create: Row }).create,
        }),
      },
      permission: { createMany: async () => ({}), findMany: async () => [] },
      role: {
        createMany: async () => ({ count: 0 }),
        findUniqueOrThrow: async () => ({ id: 'r' }),
        findMany: async () => [{ id: 'r' }],
      },
      rolePermission: { createMany: async () => ({}) },
      library: {
        findFirst: async () => null,
        findMany: async () => [],
        create: async ({ data }: { data: Row }) => insert('libraries', data),
      },
      libraryFolder: { create: async ({ data }: { data: Row }) => insert('folders', data) },
      storageLocation: {
        findMany: async () => read().locations,
        create: async ({ data }: { data: Row }) => insert('locations', data),
      },
      session: {
        create: async ({ data }: { data: Row }) => {
          if (failSession.value) throw new Error('banco caiu');
          return insert('sessions', data);
        },
      },
      auditLog: { create: async ({ data }: { data: Row }) => insert('audits', data) },
      $executeRaw: async (sql: TemplateStringsArray) => void locks.push(sql.join('')),
    };
  };

  const prisma = {
    ...client(() => state),
    $transaction: <T>(run: (tx: ReturnType<typeof client>) => Promise<T>): Promise<T> => {
      const next = queue.then(async () => {
        const draft = copy(state);
        const result = await run(client(() => draft));
        state = draft;
        return result;
      });
      queue = next.catch(() => undefined);
      return next;
    },
  };
  return { prisma, locks, failSession, state: () => state };
}

let media: string;
beforeEach(() => {
  media = mkdtempSync(path.join(tmpdir(), 'nexora-skip-'));
});
afterEach(() => rmSync(media, { recursive: true, force: true }));

const meta = { ip: '127.0.0.1', userAgent: 'vitest' };

function setup(setupSkip = true) {
  const db = fakeDatabase();
  const env = { setupSkip, mediaRoots: [media], sessionTtlDays: 30, cookieSecure: false };
  const storage = new StorageService(db.prisma as never, {} as never, env as never);
  const sessions = new SessionService(db.prisma as never, env as never);
  const service = new SetupService(db.prisma as never, storage, sessions, env as never);
  return { db, service, sessions };
}

describe('pular configuração', () => {
  it('status só oferece enquanto habilitado e sem configuração', async () => {
    const enabled = setup();
    await expect(enabled.service.status()).resolves.toMatchObject({ needsSetup: true, skipAvailable: true });
    await enabled.service.skip(meta);
    await expect(enabled.service.status()).resolves.toMatchObject({ needsSetup: false, skipAvailable: false });
    await expect(setup(false).service.status()).resolves.toMatchObject({ needsSetup: true, skipAvailable: false });
  });

  it('desabilitado: 403 sem gravar nada, mesmo antes do setup', async () => {
    const { db, service } = setup(false);
    await expect(service.skip(meta)).rejects.toMatchObject({ code: 'SETUP_SKIP_DISABLED', status: 403 });
    expect(db.state()).toEqual(empty());
    expect(db.locks).toEqual([]);
    expect(readdirSync(media)).toEqual([]);
  });

  it.each([
    ['marca de conclusão', (state: State) => state.settings.push({ key: 'setup.completed', value: {} })],
    ['usuário existente', (state: State) => state.users.push({ id: 'u' })],
  ])('já configurado (%s): 409 sem criar usuário', async (_label, prepare) => {
    const { db, service } = setup();
    prepare(db.state());
    const users = db.state().users.length;
    await expect(service.skip(meta)).rejects.toMatchObject({ code: 'SETUP_ALREADY_COMPLETED', status: 409 });
    expect(db.state().users).toHaveLength(users);
    expect(db.state().sessions).toEqual([]);
  });

  it('cria o administrador de teste, os padrões, a biblioteca de sistema, a sessão e a auditoria', async () => {
    const { db, service } = setup();
    const result = await service.skip(meta);
    const state = db.state();
    const { email, password } = result.credentials;

    expect(email).toBe('admin@nexora.local');
    expect(email).toBe(email.trim().toLowerCase());
    expect(password).toMatch(/^Aa1![A-Za-z0-9_-]{24}$/);

    expect(state.users).toHaveLength(1);
    const user = state.users[0]!;
    expect(user).toMatchObject({
      name: 'Administrador de testes',
      email,
      roleId: 'r',
      lastLoginAt: expect.any(Date),
      preference: { create: { language: 'pt-BR', accentColor: '#ECEAE4' } },
    });
    expect(String(user.passwordHash)).toMatch(/^\$argon2id\$/);
    await expect(verifyPassword(String(user.passwordHash), password)).resolves.toBe(true);

    expect(state.settings).toEqual([
      { key: 'setup.completed', value: { completedAt: expect.any(String), skipped: true } },
      { key: 'server.name', value: 'Nexora' },
      { key: 'server.language', value: 'pt-BR' },
    ]);
    expect(state.libraries).toEqual([expect.objectContaining({ name: 'Não classificados', isSystem: true })]);
    expect(state.folders).toEqual([expect.objectContaining({ relativePath: '.nexora-unclassified' })]);
    expect(existsSync(path.join(media, '.nexora-unclassified'))).toBe(true);

    expect(state.sessions).toEqual([
      expect.objectContaining({ userId: user.id, tokenHash: hashToken(result.token), ipAddress: meta.ip }),
    ]);
    expect(state.audits).toEqual([
      expect.objectContaining({
        action: 'setup.skipped',
        userId: user.id,
        ipAddress: meta.ip,
        details: { skipped: true },
      }),
    ]);
    expect(db.locks.filter((sql) => sql.includes('nexora.setup'))).toHaveLength(1);

    // A senha em texto puro não é gravada em lugar nenhum.
    expect(JSON.stringify(state)).not.toContain(password);
    expect(result.user).toMatchObject({ email, role: { name: 'Administrator' }, preferences: { uiVariant: 'MINIMAL' } });
    expect(Object.keys(result).sort()).toEqual(['credentials', 'expiresAt', 'token', 'user']);
    // Nem caminhos do servidor nem o hash saem na resposta.
    const body = JSON.stringify(result);
    expect(body).not.toContain(path.basename(media));
    expect(body).not.toContain('argon2');
  });

  it('cada instalação recebe uma senha diferente', async () => {
    const first = await setup().service.skip(meta);
    const second = await setup().service.skip(meta);
    expect(first.credentials.password).not.toBe(second.credentials.password);
    expect(first.token).not.toBe(second.token);
  });

  it('pedidos concorrentes criam um único administrador', async () => {
    const { db, service } = setup();
    const results = await Promise.allSettled([service.skip(meta), service.skip(meta)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'SETUP_ALREADY_COMPLETED' },
    });
    expect(db.state().users).toHaveLength(1);
    expect(db.state().libraries).toHaveLength(1);
  });

  it('falha na transação não deixa usuário nem pasta para trás', async () => {
    const { db, service } = setup();
    db.failSession.value = true;
    await expect(service.skip(meta)).rejects.toThrow('banco caiu');
    expect(db.state()).toEqual(empty());
    expect(readdirSync(media)).toEqual([]);
  });
});

describe('POST /api/setup/skip', () => {
  function controller(setupSkip = true) {
    const context = setup(setupSkip);
    const cookie = vi.fn();
    const request = { ip: '10.0.0.1', headers: { 'user-agent': 'vitest' } } as never;
    const instance = new SetupController(context.service, context.sessions);
    return { ...context, cookie, request, instance, call: () => instance.skip(request, { cookie } as never) };
  }

  it('é pública como o restante do setup', () => {
    expect(Reflect.getMetadata(IS_PUBLIC, SetupController.prototype.skip)).toBe(true);
  });

  it('grava o cookie de sessão e responde só usuário e credenciais', async () => {
    const { db, cookie, call } = controller();
    const body = await call();
    expect(Object.keys(body).sort()).toEqual(['credentials', 'user']);
    expect(Object.keys(body.credentials).sort()).toEqual(['email', 'password']);
    expect(cookie).toHaveBeenCalledWith(
      SESSION_COOKIE,
      expect.any(String),
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', path: '/', expires: expect.any(Date) }),
    );
    expect(db.state().sessions[0]!.tokenHash).toBe(hashToken(cookie.mock.calls[0]![1] as string));
  });

  it('desabilitado: nenhum cookie', async () => {
    const { cookie, call } = controller(false);
    await expect(call()).rejects.toMatchObject({ code: 'SETUP_SKIP_DISABLED' });
    expect(cookie).not.toHaveBeenCalled();
  });

  it('tem o mesmo limite de tentativas do setup, no mesmo contador', async () => {
    const { instance, request, call } = controller(false);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await expect(call()).rejects.toMatchObject({ code: 'SETUP_SKIP_DISABLED' });
    }
    await expect(call()).rejects.toMatchObject({ code: 'TOO_MANY_ATTEMPTS', status: 429 });
    await expect(instance.run({} as never, request, {} as never)).rejects.toMatchObject({ status: 429 });
  });
});

describe('código de configuração', () => {
  const service = (setupCode: string | null) =>
    new SetupService({ serverSetting: { findUnique: async () => null }, user: { count: async () => 0 } } as never, {} as never, {} as never, { setupCode } as never);

  it('sem código exigido, qualquer pedido passa', () => {
    expect(() => service(null).assertCode(undefined)).not.toThrow();
  });

  it('aceita o código sem depender de maiúsculas, hífens ou espaços, e recusa o resto', () => {
    const setup = service('ABCD-EFGH-JKMN');
    for (const given of ['ABCD-EFGH-JKMN', 'abcdefghjkmn', ' abcd efgh jkmn ']) {
      expect(() => setup.assertCode(given)).not.toThrow();
    }
    for (const given of [undefined, '', '-', 'ABCD-EFGH', ['ABCD-EFGH-JKMN'], 'x'.repeat(5000)]) {
      expect(() => setup.assertCode(given)).toThrow(expect.objectContaining({ code: 'SETUP_CODE_INVALID' }));
    }
  });

  it('gera códigos longos e diferentes', () => {
    const codes = Array.from({ length: 50 }, () => new SetupCode('auto').value!);
    expect(new Set(codes).size).toBe(50);
    for (const code of codes) expect(code).toMatch(/^([A-HJKMNP-Z2-9]{4}-){2}[A-HJKMNP-Z2-9]{4}$/);
  });

  it('é exigido no setup e no atalho de teste antes de qualquer outra coisa', async () => {
    const instance = new SetupController(service('ABCD-EFGH-JKMN'), {} as never);
    const request = { ip: '10.0.0.9', headers: { 'x-setup-code': 'errado' } } as never;
    await expect(instance.run({} as never, request, {} as never)).rejects.toMatchObject({ code: 'SETUP_CODE_INVALID', status: 403 });
    await expect(instance.skip(request, {} as never)).rejects.toMatchObject({ code: 'SETUP_CODE_INVALID', status: 403 });
    expect(() => instance.checkCode(request)).toThrow(expect.objectContaining({ code: 'SETUP_CODE_INVALID' }));
  });
});
