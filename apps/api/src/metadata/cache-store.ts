/** Cache persistente das respostas dos provedores, sobre `MetadataCacheEntry`. */
import type { PrismaClient } from '@nexora/database';
import type { ProviderCacheEntry, ProviderCacheStore } from './types';

const MAX_ENTRY_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_AGE_MS = 30 * 86_400_000;
const DEFAULT_MAX_BYTES = 200 * 1024 * 1024;

export class PrismaMetadataCache implements ProviderCacheStore {
  constructor(private readonly prisma: Pick<PrismaClient, 'metadataCacheEntry'>) {}

  /** Falha do cache não derruba a consulta. */
  async get(key: string): Promise<ProviderCacheEntry | null> {
    try {
      const row = await this.prisma.metadataCacheEntry.findUnique({ where: { key } });
      return row ? { body: row.body, expiresAt: row.expiresAt, fetchedAt: row.fetchedAt } : null;
    } catch {
      return null;
    }
  }

  async set(key: string, body: string, expiresAt: Date, fetchedAt = new Date()): Promise<void> {
    const bytes = Buffer.byteLength(body);
    if (bytes > MAX_ENTRY_BYTES) return;
    const data = { body, bytes, expiresAt, fetchedAt, provider: key.split(':', 1)[0]! };
    try {
      await this.prisma.metadataCacheEntry.upsert({ where: { key }, create: { key, ...data }, update: data });
    } catch {
      // Sem cache desta resposta; a consulta já deu certo.
    }
  }
}

export async function cacheStats(
  prisma: Pick<PrismaClient, 'metadataCacheEntry'>,
): Promise<{ entries: number; bytes: number }> {
  const total = await prisma.metadataCacheEntry.aggregate({ _count: { _all: true }, _sum: { bytes: true } });
  return { entries: total._count._all, bytes: total._sum.bytes ?? 0 };
}

/**
 * Apaga o que venceu há mais de `maxAgeMs` (até lá serve de reserva offline) e, passando de
 * `maxBytes`, o mais antigo até caber.
 */
export async function purgeMetadataCache(
  prisma: Pick<PrismaClient, 'metadataCacheEntry'>,
  { maxAgeMs = DEFAULT_MAX_AGE_MS, maxBytes = DEFAULT_MAX_BYTES, now = Date.now() } = {},
): Promise<{ removed: number; bytes: number }> {
  const expired = { expiresAt: { lt: new Date(now - maxAgeMs) } };
  const old = await prisma.metadataCacheEntry.aggregate({ where: expired, _sum: { bytes: true } });
  let { count: removed } = await prisma.metadataCacheEntry.deleteMany({ where: expired });
  let bytes = old._sum.bytes ?? 0;

  let excess = (await cacheStats(prisma)).bytes - maxBytes;
  if (excess > 0) {
    const rows = await prisma.metadataCacheEntry.findMany({
      orderBy: [{ fetchedAt: 'asc' }, { key: 'asc' }],
      select: { key: true, bytes: true },
    });
    const keys: string[] = [];
    for (const row of rows) {
      if (excess <= 0) break;
      keys.push(row.key);
      excess -= row.bytes;
      bytes += row.bytes;
    }
    for (let start = 0; start < keys.length; start += 1000) {
      const batch = keys.slice(start, start + 1000);
      removed += (await prisma.metadataCacheEntry.deleteMany({ where: { key: { in: batch } } })).count;
    }
  }
  return { removed, bytes };
}
