import type { Prisma, PrismaClient } from '@nexora/database';
import { computeSha256, type PathGuard } from '@nexora/media';
import { stat } from 'node:fs/promises';
import { externalAliases, PROVIDERS } from './metadata';
import { lockCatalog } from './register';

type Tx = Prisma.TransactionClient;

const ATTEMPTS = 3;

export const inLibrary = (libraryId: string): Prisma.MediaVersionWhereInput => ({
  OR: [{ mediaItem: { libraryId } }, { episode: { season: { series: { mediaItem: { libraryId } } } } }],
});

export interface Duplicate {
  mediaItemId: string;
  sortTitle: string;
  /** Títulos anteriores à troca por um fornecedor de informações. */
  aliases: string[];
  year: number | null;
  originalYear: number | null;
  episode: { season: number; number: number } | null;
}

export class DuplicateError extends Error {
  constructor(readonly mediaItemId: string) {
    super('Um arquivo com o mesmo conteúdo já existe nesta biblioteca.');
  }
}

export interface DuplicateQuery {
  libraryId: string;
  bytes: number;
  /** Só é chamado quando há outro arquivo do mesmo tamanho. */
  checksum: () => Promise<string>;
  /** O próprio arquivo, quando já está no destino. */
  own?: { storageLocationId: string; relativePath: string };
}

const itemFields = {
  sortTitle: true,
  year: true,
  externalMetadata: { where: { provider: { in: PROVIDERS } }, select: { payload: true } },
} satisfies Prisma.MediaItemSelect;

const candidateInclude = {
  storageLocation: { select: { path: true } },
  version: {
    include: {
      mediaItem: { select: itemFields },
      episode: {
        include: { season: { include: { series: { include: { mediaItem: { select: itemFields } } } } } },
      },
    },
  },
} satisfies Prisma.MediaFileInclude;

/** Arquivos de mesmo tamanho na biblioteca que ainda existem no disco. */
async function candidates(db: Tx, guard: PathGuard, query: DuplicateQuery) {
  const rows = await db.mediaFile.findMany({
    where: { bytes: BigInt(query.bytes), version: inLibrary(query.libraryId) },
    include: candidateInclude,
    orderBy: { createdAt: 'asc' },
  });
  const present = [];
  for (const row of rows) {
    const { own } = query;
    if (own && row.storageLocationId === own.storageLocationId && row.relativePath === own.relativePath) continue;
    try {
      const absolute = await guard.resolveInside(row.storageLocation.path, row.relativePath);
      const info = await stat(absolute);
      if (!info.isFile() || info.size !== query.bytes) continue;
      // Sem hash (indexado pelo scan) ou alterado depois: o hash precisa ser recalculado.
      const stale = !row.checksum || row.modifiedAt?.getTime() !== info.mtime.getTime();
      present.push({ row, absolute, modifiedAt: info.mtime, stale });
    } catch {
      // Ausente ou inacessível não vale como cópia existente: nada é descartado por causa dele.
    }
  }
  return present;
}

async function refreshChecksums(prisma: PrismaClient, guard: PathGuard, query: DuplicateQuery): Promise<void> {
  const found = await candidates(prisma, guard, query);
  if (!found.length) return;
  await query.checksum();
  for (const { row, absolute, modifiedAt, stale } of found) {
    if (!stale) continue;
    const checksum = await computeSha256(absolute).catch(() => null);
    if (checksum) await prisma.mediaFile.update({ where: { id: row.id }, data: { checksum, modifiedAt } });
  }
}

/**
 * Executa `run` numa transação com o catálogo da biblioteca travado, informando os arquivos de
 * conteúdo idêntico. Hashes pendentes são calculados fora da transação.
 */
export async function withDuplicates<T>(
  prisma: PrismaClient,
  guard: PathGuard,
  query: DuplicateQuery,
  run: (tx: Tx, duplicates: Duplicate[]) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    await refreshChecksums(prisma, guard, query);
    const outcome = await prisma.$transaction(
      async (tx) => {
        await lockCatalog(tx, query.libraryId);
        const found = await candidates(tx, guard, query);
        // Surgiu um candidato sem hash entre o cálculo e a trava: repete.
        if (found.some((c) => c.stale) && attempt < ATTEMPTS) return null;
        const checksum = found.length ? await query.checksum() : null;
        const duplicates = found
          .filter((c) => c.row.checksum === checksum)
          .map(({ row: { version } }): Duplicate => {
            const item = version.mediaItem ?? version.episode!.season.series.mediaItem;
            return {
              mediaItemId: version.mediaItemId ?? version.episode!.season.seriesId,
              sortTitle: item.sortTitle,
              year: item.year,
              ...externalAliases(item.externalMetadata),
              episode: version.episode
                ? { season: version.episode.season.number, number: version.episode.number }
                : null,
            };
          });
        return { value: await run(tx, duplicates) };
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
    if (outcome) return outcome.value;
  }
}
