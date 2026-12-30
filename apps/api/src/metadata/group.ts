/** Agrupamento de animes: cada obra do provedor vira uma temporada. Sem rede nem banco. */
import type { EngineGrouping } from '@nexora/shared';
import type { ProviderEpisode, ProviderRelation } from './types';

export const CHAIN_FORMATS: readonly string[] = ['TV', 'TV_SHORT', 'ONA'];
export const MAX_CHAIN = 12;

export interface ChainNode {
  externalId: string;
  format: string | null;
  episodesCount: number | null;
  startDate: string | null;
  title: string | null;
  relations: ProviderRelation[];
}

export interface ChainEntry extends ChainNode {
  seasonNumber: number;
  primary: boolean;
}

export interface AnimeChain {
  entries: ChainEntry[];
  anchorSeason: number;
}

export const inChain = (format: string | null) => CHAIN_FORMATS.includes(format?.toUpperCase() ?? '');

const relates = (from: ChainNode, to: string, relation: 'PREQUEL' | 'SEQUEL') =>
  from.relations.some((item) => item.externalId === to && item.relation === relation);

/**
 * `group`: componente ligado por PREQUEL/SEQUEL recíprocos, só entre formatos de temporada.
 * Passando de 12 obras, ficam as mais próximas da âncora (em número de ligações).
 */
export function buildAnimeChain(
  anchorId: string,
  nodes: Map<string, ChainNode>,
  grouping: EngineGrouping,
): AnimeChain {
  const anchor = nodes.get(anchorId);
  if (!anchor) return { entries: [], anchorSeason: 0 };
  if (grouping === 'separate' || !inChain(anchor.format)) {
    return { entries: [{ ...anchor, seasonNumber: 1, primary: true }], anchorSeason: 1 };
  }

  /** Posição relativa à âncora: antes (negativa) ou depois (positiva). */
  const position = new Map<string, number>([[anchorId, 0]]);
  const queue = [anchorId];
  for (let index = 0; index < queue.length && position.size < MAX_CHAIN; index += 1) {
    const node = nodes.get(queue[index]!)!;
    for (const relation of node.relations) {
      if (position.size >= MAX_CHAIN) break;
      const { relation: type, externalId } = relation;
      if (type !== 'PREQUEL' && type !== 'SEQUEL') continue;
      const other = nodes.get(externalId);
      if (!other || position.has(externalId) || !inChain(other.format)) continue;
      if (!relates(other, node.externalId, type === 'SEQUEL' ? 'PREQUEL' : 'SEQUEL')) continue;
      position.set(externalId, position.get(node.externalId)! + (type === 'SEQUEL' ? 1 : -1));
      queue.push(externalId);
    }
  }

  const entries = [...position.keys()]
    .map((id) => nodes.get(id)!)
    .sort((a, b) => {
      if (a.startDate && b.startDate && a.startDate !== b.startDate) return a.startDate < b.startDate ? -1 : 1;
      const direction = position.get(a.externalId)! - position.get(b.externalId)!;
      // Sem data vai para o fim, a não ser que a ligação diga que vem antes da datada.
      if (Boolean(a.startDate) !== Boolean(b.startDate)) {
        const undated = a.startDate ? b : a;
        if (position.get(undated.externalId)! >= 0) return a.startDate ? -1 : 1;
      }
      return direction || a.externalId.localeCompare(b.externalId, 'en', { numeric: true });
    })
    .map((node, index) => ({ ...node, seasonNumber: index + 1, primary: node.externalId === anchorId }));
  return { entries, anchorSeason: entries.find((entry) => entry.primary)!.seasonNumber };
}

type Countable = { seasonNumber: number; episodesCount: number | null };

/** Episódios antes de cada entrada, na ordem; null se algum total anterior for desconhecido. */
export function cumulativeOffsets(entries: readonly Countable[]): number[] | null {
  const offsets: number[] = [];
  let total = 0;
  for (const [index, entry] of entries.entries()) {
    offsets.push(total);
    if (entry.episodesCount === null) {
      if (index < entries.length - 1) return null;
    } else total += entry.episodesCount;
  }
  return offsets;
}

export interface LocalEpisode {
  seasonNumber: number;
  episodeNumber: number;
  absoluteNumber: number | null;
  grouping: EngineGrouping;
}

function byAbsolute<T extends Countable>(entries: readonly T[], offsets: number[] | null, absolute: number) {
  if (!offsets) return null;
  for (const [index, entry] of entries.entries()) {
    const relative = absolute - offsets[index]!;
    // A última entrada pode estar em exibição, sem total.
    if (relative >= 1 && (entry.episodesCount === null || relative <= entry.episodesCount)) {
      return { entry, episodeNumber: relative };
    }
  }
  return null;
}

/**
 * `separate`: há uma obra só, e todas as temporadas locais casam pelo número do episódio
 * (limitação: "temporada 2" de uma pasta única recebe os episódios da própria obra vinculada).
 */
export function resolveMappedEpisode<T extends Countable>(
  entries: readonly T[],
  local: LocalEpisode,
): { entry: T; episodeNumber: number } | null {
  const first = entries[0];
  if (!first) return null;
  if (local.grouping === 'separate') {
    const { absoluteNumber } = local;
    const useAbsolute =
      absoluteNumber !== null && first.episodesCount !== null && absoluteNumber <= first.episodesCount;
    return { entry: first, episodeNumber: useAbsolute ? absoluteNumber : local.episodeNumber };
  }

  const offsets = cumulativeOffsets(entries);
  const absolute = local.absoluteNumber;
  // Numeração corrida ("episódio 152" na temporada 1) é absoluta.
  if (
    local.seasonNumber === 1 &&
    absolute !== null &&
    first.episodesCount !== null &&
    absolute > first.episodesCount
  ) {
    const found = byAbsolute(entries, offsets, absolute);
    if (found) return found;
  }
  const season = entries.find((entry) => entry.seasonNumber === local.seasonNumber);
  if (season) return { entry: season, episodeNumber: local.episodeNumber };
  // Especiais (temporada 0) não são adivinhados.
  return absolute !== null && local.seasonNumber > 0 ? byAbsolute(entries, offsets, absolute) : null;
}

export interface MergedEpisode {
  title?: string;
  originalTitle?: string;
  overview?: string;
  airDate?: string;
  runtimeMinutes?: number;
  rating?: number;
  filler?: boolean;
  recap?: boolean;
  special?: NonNullable<ProviderEpisode['special']>;
  imageUrl?: string;
  imageProvider?: string;
  /** Provedor que deu cada valor. */
  sources: Record<string, string>;
}

export type SourcedEpisode = ProviderEpisode & { provider?: string };

const MERGED = [
  'title',
  'originalTitle',
  'overview',
  'airDate',
  'runtimeMinutes',
  'rating',
  'filler',
  'recap',
  'special',
  'imageUrl',
] as const;

/** Preenche o vazio com o próximo: primário primeiro, depois os de suporte na ordem. */
export function mergeEpisodeInfo(primary?: SourcedEpisode, support: SourcedEpisode[] = []): MergedEpisode {
  const merged: Record<string, unknown> = {};
  const sources: Record<string, string> = {};
  for (const episode of [primary, ...support]) {
    if (!episode) continue;
    for (const name of MERGED) {
      const value = episode[name];
      if (merged[name] !== undefined || value === null || value === undefined || value === '') continue;
      merged[name] = value;
      if (!episode.provider) continue;
      sources[name] = episode.provider;
      if (name === 'imageUrl') merged.imageProvider = episode.provider;
    }
  }
  return { ...merged, sources } as MergedEpisode;
}
