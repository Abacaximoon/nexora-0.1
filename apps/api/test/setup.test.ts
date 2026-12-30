import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { SetupService } from '../src/setup/setup.service';

/** Simula transação serializada pelo advisory lock, com commit só no sucesso. */
function fakeDatabase() {
  const state = { settings: new Set<string>(), users: 0, systemLibraries: 0 };
  const order: string[] = [];
  const saved = new Map<string, object>();
  let lock: Promise<unknown> = Promise.resolve();

  const client = (draft: { settings: Set<string>; users: number; systemLibraries: number }) => ({
    library: {
      findFirst: async () => (draft.systemLibraries ? { id: 'sys', folders: [{}] } : null),
      findMany: async () => [],
      create: async () => {
        draft.systemLibraries += 1;
        return { id: 'sys' };
      },
    },
    storageLocation: { findMany: async () => [] },
    serverSetting: {
      findUnique: async ({ where }: { where: { key: string } }) =>
        draft.settings.has(where.key) ? { key: where.key } : null,
      createMany: async ({ data }: { data: { key: string }[] }) => {
        for (const { key } of data) {
          if (draft.settings.has(key)) throw new Error('P2002');
          draft.settings.add(key);
        }
      },
      findMany: async () => [],
      upsert: async ({ create }: { create: { key: string; value: object } }) => {
        draft.settings.add(create.key);
        saved.set(create.key, create.value);
      },
    },
    user: {
      count: async () => draft.users,
      create: async () => {
        draft.users += 1;
        return { id: 'u', name: 'A', email: 'a@b.co', preference: null, role: { id: 'r', name: 'Administrator', permissions: [] } };
      },
    },
    permission: { createMany: async () => ({}), findMany: async () => [] },
    role: {
      createMany: async () => ({ count: 0 }),
      findUniqueOrThrow: async () => ({ id: 'r' }),
      findMany: async () => [{ id: 'r' }],
    },
    rolePermission: { createMany: async () => ({}) },
    auditLog: { create: async () => ({}) },
    $executeRaw: async (sql: TemplateStringsArray) => {
      if (sql[0]!.includes('nexora.setup')) order.push('lock');
    },
  });

  const prisma = {
    ...client(state),
    $transaction: <T>(run: (tx: ReturnType<typeof client>) => Promise<T>): Promise<T> => {
      const next = lock.then(async () => {
        const draft = { ...state, settings: new Set(state.settings) };
        const result = await run(client(draft));
        state.settings = draft.settings;
        state.users = draft.users;
        state.systemLibraries = draft.systemLibraries;
        return result;
      });
      lock = next.catch(() => undefined);
      return next;
    },
  };
  return { prisma, state, order, saved };
}

const input = {
  language: 'pt-BR',
  serverName: 'Casa',
  admin: { name: 'Admin', email: 'A@B.co', password: 'frase longa 42' },
};
const meta = { ip: null, userAgent: null };

function service(prisma: unknown) {
  const sessions = { create: vi.fn(async () => ({ token: 't', expiresAt: new Date() })) };
  const storage = { available: async () => [], guard: { roots: [] } };
  return new SetupService(prisma as never, storage as never, sessions as never, { setupSkip: false } as never);
}

describe('setup atômico', () => {
  it('só permite um administrador em requisições concorrentes', async () => {
    const db = fakeDatabase();
    const setup = service(db.prisma);
    const results = await Promise.allSettled([setup.run(input, meta), setup.run(input, meta)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'SETUP_ALREADY_COMPLETED' },
    });
    expect(db.state.users).toBe(1);
    expect(db.state.systemLibraries).toBe(1);
    // Ambas passaram a checagem prévia; a proteção veio da releitura após o lock.
    expect(db.order).toHaveLength(2);
  });

  it('nunca roda de novo depois de concluído', async () => {
    const db = fakeDatabase();
    await service(db.prisma).run(input, meta);
    await expect(service(db.prisma).run(input, meta)).rejects.toMatchObject({
      code: 'SETUP_ALREADY_COMPLETED',
    });
  });

  it('o motor de metadados só é autorizado com o aceite explícito', async () => {
    const denied = fakeDatabase();
    await service(denied.prisma).run({ ...input, metadataConsent: false }, meta);
    expect(denied.saved.size).toBe(0);

    const accepted = fakeDatabase();
    await service(accepted.prisma).run({ ...input, metadataConsent: true }, meta);
    expect(accepted.saved.get('metadata.engine')).toMatchObject({ consent: true, autoIdentify: true, consentedBy: 'u' });
  });

  it('recusa senha fraca antes de gravar', async () => {
    const db = fakeDatabase();
    await expect(
      service(db.prisma).run({ ...input, admin: { ...input.admin, password: '123' } }, meta),
    ).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });
    expect(db.state.users).toBe(0);
    // Nada de biblioteca de sistema antes do setup.
    expect(db.state.systemLibraries).toBe(0);
  });
});
