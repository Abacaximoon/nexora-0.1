/** Partes da correção manual comuns aos fornecedores de informações. */
import { Logger } from '@nestjs/common';
import { TVMAZE, versionNeedsArtwork } from '@nexora/catalog';
import type { MetadataProvider, TmdbJobRef } from '@nexora/shared';
import { conflict } from '../core/errors';
import type { PrismaService } from '../core/prisma.service';
import type { QueueService } from '../core/queue.service';
import { heldElsewhere, markPending, restorePending, type MetadataRow } from './state';

const otherProvider = () =>
  conflict(
    'METADATA_OTHER_PROVIDER',
    'Esta obra já usa informações de outro fornecedor. Desvincule antes de trocar.',
  );

export function assertOwnProvider(rows: MetadataRow[], provider: MetadataProvider): void {
  if (heldElsewhere(rows, provider)) throw otherProvider();
}

/** Marca o pedido como pendente e enfileira; o outro fornecedor é conferido de novo sob a trava. */
export async function requestLink(
  prisma: PrismaService,
  queue: QueueService,
  itemId: string,
  requested: string | null,
  provider: MetadataProvider,
): Promise<TmdbJobRef> {
  const free = await markPending(
    prisma,
    itemId,
    requested,
    async (tx) => !heldElsewhere(await tx.externalMetadata.findMany({ where: { mediaItemId: itemId } }), provider),
    provider,
  );
  if (!free) throw otherProvider();
  try {
    const payload = {
      itemId,
      ...(provider === TVMAZE ? { provider } : {}),
      requested,
      requestedAt: new Date().toISOString(),
    };
    const { job } = await queue.enqueue({ type: 'METADATA', targetId: itemId, payload });
    return { jobId: job.id, status: job.status };
  } catch (error) {
    await restorePending(prisma, itemId, null, provider);
    throw error;
  }
}

const logger = new Logger('MetadataThumbnails');

/** Sem a arte do fornecedor, o que faltar volta a ser gerado do próprio vídeo. */
export async function restoreThumbnails(
  prisma: PrismaService,
  queue: QueueService,
  cacheDir: string,
  itemId: string,
): Promise<void> {
  const versions = await prisma.mediaVersion.findMany({
    where: { OR: [{ mediaItemId: itemId }, { episode: { season: { seriesId: itemId } } }] },
    include: { files: { select: { id: true } }, episode: { select: { season: { select: { seriesId: true } } } } },
  });
  const series = new Map<string, boolean>();
  try {
    for (const version of versions) {
      const file = version.files[0];
      if (!file || !(await versionNeedsArtwork(prisma, version, cacheDir, series))) continue;
      await queue.enqueue({ type: 'THUMBNAIL', targetId: file.id, payload: { fileId: file.id, force: false } });
    }
  } catch (error) {
    // O próximo scan completa o que faltar.
    logger.warn(`Miniaturas não enfileiradas (${itemId}): ${(error as Error).message}`);
  }
}
