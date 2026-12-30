import { providerOf, TMDB } from '@nexora/catalog';
import type { Prisma, PrismaClient } from '@nexora/database';
import type {
  CommunityRating,
  MetadataProvider,
  TmdbItemState,
  TmdbMatchStatus,
  TmdbMediaKind,
  TvmazeItemState,
} from '@nexora/shared';
import type { Fields, Snapshot } from './fields';

/** `ExternalMetadata.payload` dos fornecedores "tmdb" e "tvmaze". */
export interface TmdbPayload {
  status: TmdbMatchStatus;
  /** Vínculo escolhido pelo usuário. */
  manual: boolean;
  /** Estado a restaurar se o pedido pendente falhar. */
  previousStatus: TmdbMatchStatus | null;
  pendingAt?: string | null;
  /** Vínculo pedido e ainda não aplicado, ex.: "movie:550". */
  requested: string | null;
  error: string | null;
  /** Títulos anteriores (normalizados). */
  aliases: string[];
  rating: CommunityRating | null;
  /** Página de origem (TVmaze). */
  url?: string | null;
  original: Fields;
  applied: Fields;
  episodes: Record<string, Snapshot>;
  seasons: Record<string, Snapshot>;
}

export type MetadataRow = { externalId: string; payload: Prisma.JsonValue; fetchedAt: Date; provider?: string };

export function readPayload(row: Pick<MetadataRow, 'payload'> | null | undefined): TmdbPayload {
  const value = (row?.payload ?? {}) as unknown as Partial<TmdbPayload>;
  return {
    status: value.status ?? 'NONE',
    manual: value.manual === true,
    previousStatus: value.previousStatus ?? null,
    pendingAt: value.pendingAt ?? null,
    requested: value.requested ?? null,
    error: value.error ?? null,
    aliases: value.aliases ?? [],
    rating: value.rating ?? null,
    url: value.url ?? null,
    original: value.original ?? {},
    applied: value.applied ?? {},
    episodes: value.episodes ?? {},
    seasons: value.seasons ?? {},
  };
}

export const asJson = (payload: TmdbPayload) => payload as unknown as Prisma.InputJsonValue;

export function linkOf(value: string | null | undefined): { kind: TmdbMediaKind; id: number } | null {
  const match = /^(movie|tv):([1-9]\d{0,9})$/.exec(value ?? '');
  return match ? { kind: match[1] as TmdbMediaKind, id: Number(match[2]) } : null;
}

export function itemState(row: MetadataRow | null | undefined): TmdbItemState {
  const payload = readPayload(row);
  const link = linkOf(payload.requested ?? row?.externalId);
  return {
    status: payload.status,
    tmdbId: link?.id ?? null,
    mediaType: link?.kind ?? null,
    manual: payload.manual,
    fetchedAt: row && payload.status === 'MATCHED' ? row.fetchedAt.toISOString() : null,
    error: payload.error,
  };
}

export function tvmazeState(row: MetadataRow | null | undefined): TvmazeItemState {
  const { tmdbId, mediaType: _mediaType, ...state } = itemState(row);
  return { ...state, tvmazeId: tmdbId };
}

/** Vinculada ou com pedido pendente: os dados da obra são desse fornecedor. */
export const holds = (row: Pick<MetadataRow, 'payload'>) => ['MATCHED', 'PENDING'].includes(readPayload(row).status);

/** Outro fornecedor já é o dono das informações desta obra? */
export const heldElsewhere = (rows: MetadataRow[], provider: MetadataProvider) =>
  rows.some((row) => row.provider !== undefined && row.provider !== provider && holds(row));

/**
 * Serializa as gravações de informações externas de uma obra, de qualquer fornecedor. Sempre antes
 * da trava do catálogo.
 */
export async function lockTmdb(tx: Prisma.TransactionClient, itemId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`nexora.tmdb:${itemId}`}))`;
}

const key = (mediaItemId: string, provider: MetadataProvider) => ({
  mediaItemId_provider: { mediaItemId, provider },
});

/** `allow` decide, já sob a trava da obra, se o pedido ainda vale. Devolve false sem gravar nada. */
export async function markPending(
  prisma: PrismaClient,
  itemId: string,
  requested: string | null,
  allow?: (tx: Prisma.TransactionClient, row: MetadataRow | null) => Promise<boolean>,
  provider: MetadataProvider = TMDB,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockTmdb(tx, itemId);
    const row = await tx.externalMetadata.findUnique({ where: key(itemId, provider) });
    if (allow && !(await allow(tx, row))) return false;
    const current = readPayload(row);
    const payload = asJson({
      ...current,
      status: 'PENDING',
      pendingAt: new Date().toISOString(),
      previousStatus: current.status === 'PENDING' ? current.previousStatus : current.status,
      requested,
      error: null,
    });
    await tx.externalMetadata.upsert({
      where: key(itemId, provider),
      create: { mediaItemId: itemId, provider, externalId: '', payload },
      update: { payload },
    });
    return true;
  });
}

/**
 * Há um job mais novo, do mesmo fornecedor, para a mesma obra? Então o pedido atual é dele.
 */
export async function superseded(
  db: Pick<Prisma.TransactionClient, 'processingJob'>,
  job: { id: string; targetId: string | null; createdAt: Date; payload?: Prisma.JsonValue },
): Promise<boolean> {
  const newer = await db.processingJob.findMany({
    where: { type: 'METADATA', targetId: job.targetId, id: { not: job.id }, createdAt: { gt: job.createdAt } },
    select: { payload: true },
  });
  // Os jobs do motor (`engine: 'v2'`) têm fila própria: não substituem um pedido do TMDB ou do TVmaze.
  return newer.some((other) => !isEngineJob(other.payload) && providerOf(other.payload) === providerOf(job.payload));
}

export const isEngineJob = (payload: unknown) => (payload as { engine?: unknown } | null | undefined)?.engine === 'v2';

/** O pedido pendente não vai acontecer: volta ao estado anterior, guardando o motivo. */
export async function restorePending(
  prisma: PrismaClient,
  itemId: string,
  error: string | null,
  provider: MetadataProvider = TMDB,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockTmdb(tx, itemId);
    const row = await tx.externalMetadata.findUnique({ where: key(itemId, provider) });
    if (!row) return;
    const current = readPayload(row);
    const pending = current.status === 'PENDING';
    if (!pending && error === null) return;
    await tx.externalMetadata.update({
      where: key(itemId, provider),
      data: {
        payload: asJson({
          ...current,
          status: pending ? (current.previousStatus ?? 'NONE') : current.status,
          previousStatus: null,
          requested: null,
          error,
        }),
      },
    });
  });
}
