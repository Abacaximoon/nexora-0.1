import type { TmdbMatchStatus } from '@/lib/types';

/** Um fornecedor por obra: vinculada ou em busca em um, o outro não toca. */
export const isLinked = (state: { status: TmdbMatchStatus } | null | undefined, externalId: number | null | undefined) =>
  Boolean(state) && (state!.status === 'PENDING' || state!.status === 'MATCHED' || externalId != null);

export const otherProviderMessage = (name: string) => `Esta série usa dados do ${name}. Para trocar, desvincule primeiro.`;
