import type { PrismaClient } from '@nexora/database';
import { describe, expect, it } from 'vitest';
import { purgeMetadataCache, PrismaMetadataCache } from '../src/metadata/cache-store';
import {
  applyProviderOutcome,
  applySettingsUpdate,
  defaultEngineSettings,
  parseEngineState,
  readEngineSettings,
  recordProviderHealth,
  updateEngineSettings,
} from '../src/metadata/settings';

const state = () => parseEngineState(undefined);
const NOW = new Date('2026-05-01T12:00:00Z');

function fakePrisma() {
  let value: unknown;
  const prisma = {
    $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
    $executeRaw: async () => 0,
    serverSetting: {
      findUnique: async () => (value === undefined ? null : { value }),
      upsert: async ({ create }: { create: { value: unknown } }) => {
        value = structuredClone(create.value);
      },
    },
  };
  return prisma as unknown as PrismaClient;
}

describe('configurações do motor', () => {
  it('começa sem consentimento e mescla valores parciais ou estragados', () => {
    expect(state()).toMatchObject({ ...defaultEngineSettings(), health: {}, errors: [], lastSyncAt: null });
    const partial = parseEngineState({
      consent: true,
      language: 'xx_invalido',
      concurrency: 99,
      priority: { anime: ['kitsu', 'nada', 'kitsu'] },
      providers: { jikan: { enabled: false } },
    });
    expect(partial).toMatchObject({ ready: true, language: 'pt-BR', concurrency: 'auto' });
    expect(partial.priority.anime).toEqual(['kitsu', 'anilist', 'jikan']);
    expect(partial.providers.jikan.enabled).toBe(false);
    expect(partial.providers.anilist.enabled).toBe(true);
  });

  it('valida prioridade, concorrência, idioma e booleanos', () => {
    const update = (value: object) => () => applySettingsUpdate(state(), value);
    for (const bad of [
      { priority: { anime: ['nada'] } },
      { priority: { anime: ['kitsu', 'kitsu'] } },
      { providers: { nada: { enabled: true } } },
      { concurrency: 0 },
      { concurrency: 1.5 },
      { language: 'portugues' },
      { fetchPosters: 'sim' },
      { animeGrouping: 'x' },
    ]) {
      expect(update(bad)).toThrowError(expect.objectContaining({ code: 'METADATA_INVALID_INPUT', status: 400 }));
    }
    expect(applySettingsUpdate(state(), { priority: { anime: ['kitsu'] }, concurrency: 4 })).toMatchObject({
      priority: { anime: ['kitsu', 'anilist', 'jikan'] },
      concurrency: 4,
    });
  });

  it('só liga a identificação automática com consentimento e limpa ao revogar', async () => {
    const prisma = fakePrisma();
    await expect(updateEngineSettings(prisma, { autoIdentify: true })).rejects.toMatchObject({
      code: 'METADATA_CONSENT_REQUIRED',
      status: 400,
    });
    const on = await updateEngineSettings(prisma, { consent: true, autoIdentify: true }, { actorId: 'u1' });
    expect(on).toMatchObject({ ready: true, autoIdentify: true });
    expect(on).not.toHaveProperty('consentedBy');
    expect(on.consentedAt).toBe((await updateEngineSettings(prisma, { consent: true })).consentedAt);
    const off = await updateEngineSettings(prisma, { consent: false, autoIdentify: true });
    expect(off).toMatchObject({ ready: false, autoIdentify: false, consentedAt: null });
  });

  it('guarda saúde e no máximo 20 erros, sem endereços, e a atualização não os apaga', async () => {
    let current = state();
    current = applyProviderOutcome(current, 'kitsu', { ok: true }, NOW);
    for (let index = 0; index < 25; index += 1) {
      current = applyProviderOutcome(current, 'kitsu', { ok: false, error: `falha ${index} https://x.y/z` }, NOW);
    }
    expect(current.errors).toHaveLength(20);
    expect(current.errors[0]!.message).toBe('falha 24 [endereço omitido]');
    expect(current.health.kitsu).toMatchObject({ state: 'degraded', lastSuccessAt: NOW.toISOString() });
    expect(applyProviderOutcome(state(), 'jikan', { ok: false, error: 'x' }, NOW).health.jikan!.state).toBe('unavailable');

    const prisma = fakePrisma();
    await recordProviderHealth(prisma, 'anilist', { ok: false, error: 'x' });
    await updateEngineSettings(prisma, { fetchPosters: false });
    await expect(readEngineSettings(prisma)).resolves.toMatchObject({ fetchPosters: false });
    const stored = await (prisma.serverSetting.findUnique as unknown as () => Promise<{ value: unknown }>)();
    expect(parseEngineState(stored.value).errors).toHaveLength(1);
  });
});

describe('cache persistente', () => {
  it('não lança, ignora corpo grande e usa o prefixo como provedor', async () => {
    const saved: unknown[] = [];
    const cache = new PrismaMetadataCache({
      metadataCacheEntry: {
        findUnique: async () => Promise.reject(new Error('sem banco')),
        upsert: async (args: unknown) => void saved.push(args),
      },
    } as never);
    await expect(cache.get('kitsu:a')).resolves.toBeNull();
    await cache.set('kitsu:a', 'x'.repeat(2 * 1024 * 1024 + 1), NOW);
    await cache.set('kitsu:a', 'ação', NOW);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ create: { provider: 'kitsu', bytes: 6 } });
  });

  it('limpa o vencido e depois o mais antigo até caber', async () => {
    let rows = [
      { key: 'a', bytes: 10, expiresAt: new Date(0), fetchedAt: new Date(0) },
      { key: 'b', bytes: 60, expiresAt: NOW, fetchedAt: new Date(1) },
      { key: 'c', bytes: 60, expiresAt: NOW, fetchedAt: new Date(2) },
    ];
    type Where = { expiresAt?: { lt: Date }; key?: { in: string[] } };
    const match = (where?: Where) =>
      rows.filter((r) => !where || (where.expiresAt ? r.expiresAt < where.expiresAt.lt : where.key!.in.includes(r.key)));
    const metadataCacheEntry = {
      aggregate: async ({ where }: { where?: Where }) => ({
        _count: { _all: match(where).length },
        _sum: { bytes: match(where).reduce((sum, r) => sum + r.bytes, 0) },
      }),
      deleteMany: async ({ where }: { where: Where }) => {
        const gone = new Set(match(where));
        rows = rows.filter((r) => !gone.has(r));
        return { count: gone.size };
      },
      findMany: async () => [...rows].sort((a, b) => a.fetchedAt.getTime() - b.fetchedAt.getTime()),
    };
    await expect(
      purgeMetadataCache({ metadataCacheEntry } as never, { maxBytes: 100, now: NOW.getTime() }),
    ).resolves.toEqual({ removed: 2, bytes: 70 });
    expect(rows.map((r) => r.key)).toEqual(['c']);
  });
});
