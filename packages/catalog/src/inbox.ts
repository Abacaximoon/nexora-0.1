import type { Prisma } from '@nexora/database';
import type { Identification, ProbeResult } from '@nexora/media';

export const json = (value: unknown) => value as Prisma.InputJsonValue;

/** IMPORTED e IGNORED são terminais: só uma ação explícita (restaurar, rescan) os reabre. */
export const OPEN_INBOX = { notIn: ['IMPORTED', 'IGNORED'] } satisfies Prisma.EnumInboxStatusFilter;

/** Atualiza somente se o item continua aberto; false quando outro processo o encerrou. */
export async function updateOpenInbox(
  db: Prisma.TransactionClient,
  id: string,
  data: Prisma.InboxFileUncheckedUpdateManyInput,
): Promise<boolean> {
  const { count } = await db.inboxFile.updateMany({ where: { id, status: OPEN_INBOX }, data });
  return count === 1;
}

export interface SuggestionInput {
  identification: Identification;
  probe: ProbeResult | null;
  filename: string;
  relativePath: string;
  libraryType: string | null;
  conflict?: 'DUPLICATE';
  /** Correções do usuário, reaplicadas a cada reprocessamento. */
  userEdits?: Record<string, unknown>;
}

/** Campos de topo prontos para preencher o formulário, mais os dados brutos da análise. */
export function buildSuggestion(input: SuggestionInput): Prisma.InputJsonValue {
  const { parsed, identity, confidence } = input.identification;
  const episode = identity?.kind === 'episode' ? identity : null;
  const isEpisode = episode !== null || parsed.kind === 'episode';
  return json({
    type: isEpisode || input.libraryType === 'SERIES' || input.libraryType === 'ANIME' ? 'SERIES' : 'MOVIE',
    title: identity?.title ?? parsed.title,
    year: parsed.year,
    seasonNumber: episode?.season ?? parsed.season,
    episodeNumber: episode?.episode ?? parsed.episode ?? parsed.absoluteEpisode,
    absoluteNumber: parsed.absoluteEpisode,
    ...input.userEdits,
    parsed,
    probe: input.probe,
    filename: input.filename,
    relativePath: input.relativePath,
    confidence,
    ...(input.conflict ? { conflict: input.conflict } : {}),
    ...(input.userEdits ? { userEdits: input.userEdits } : {}),
  });
}