/** Pontuação dos candidatos de busca contra o que se sabe do arquivo local. Sem rede nem banco. */
import { normalizeSearchText } from '@nexora/shared';
import type { EngineKind, ProviderCandidate } from './types';

export interface MatchQuery {
  title: string;
  year: number | null;
  kind: EngineKind;
  aliases?: string[];
  preferFormats?: string[];
  avoidFormats?: string[];
}

export interface CandidateScore {
  score: number;
  titleScore: number;
  yearScore: number;
  formatScore: number;
  exact: boolean;
}

export interface MatchResult {
  status: 'MATCHED' | 'AMBIGUOUS' | 'NOT_FOUND';
  best: ProviderCandidate | null;
  alternatives: ProviderCandidate[];
}

const AUTO_SCORE = 0.86;
const SUGGEST_SCORE = 0.55;
const MARGIN = 0.08;
const EPSILON = 1e-9;

/** Sem acentos, caixa nem pontuação. */
const titleKey = (value: string) =>
  normalizeSearchText(value)
    .replace(/&/g, ' e ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

function compare(query: string, candidate: string): number {
  if (!query || !candidate) return 0;
  if (query === candidate) return 1;
  const [short, long] = query.length <= candidate.length ? [query, candidate] : [candidate, query];
  if (short.length >= 4 && ` ${long} `.includes(` ${short} `)) return 0.85;
  const wanted = new Set(query.split(' '));
  const found = new Set(candidate.split(' '));
  const shared = [...wanted].filter((token) => found.has(token)).length;
  const jaccard = shared / new Set([...wanted, ...found]).size;
  return shared === wanted.size || jaccard >= 0.75 ? 0.75 : jaccard * 0.5;
}

export function scoreCandidate(candidate: ProviderCandidate, query: MatchQuery): CandidateScore {
  const wanted = [query.title, ...(query.aliases ?? [])].map(titleKey).filter(Boolean);
  const names = [candidate.title, candidate.originalTitle, ...(candidate.aliases ?? [])]
    .map((name) => titleKey(name ?? ''))
    .filter(Boolean);
  const titleScore = Math.max(0, ...wanted.flatMap((a) => names.map((b) => compare(a, b))));

  const distance = query.year !== null && candidate.year !== null ? Math.abs(query.year - candidate.year) : null;
  const yearScore = distance === 0 ? 1 : distance === 1 ? 0.5 : 0;
  const yearBonus = distance === 0 ? 0.12 : distance === 1 ? 0.04 : 0;

  const format = candidate.format?.toUpperCase() ?? '';
  const formatScore = query.preferFormats?.includes(format) ? 0.06 : query.avoidFormats?.includes(format) ? -0.1 : 0;

  const total = titleScore + yearBonus + formatScore;
  const score = Math.max(0, distance !== null && distance >= 2 ? total * 0.3 : total);
  return { score, titleScore, yearScore, formatScore, exact: titleScore === 1 };
}

export function chooseMatch(candidates: ProviderCandidate[], query: MatchQuery): MatchResult {
  const unique = [...new Map(candidates.map((c) => [`${c.provider}:${c.externalId}`, c])).values()];
  const ranked = unique
    .map((candidate) => ({ candidate, ...scoreCandidate(candidate, query) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.yearScore - a.yearScore ||
        a.candidate.externalId.localeCompare(b.candidate.externalId, 'en', { numeric: true }),
    );
  const [best, second] = ranked;
  const alternatives = ranked
    .filter((entry) => entry.score >= SUGGEST_SCORE)
    .slice(0, 5)
    .map((entry) => entry.candidate);
  if (!best) return { status: 'NOT_FOUND', best: null, alternatives: [] };

  const yearMismatch =
    query.year !== null && best.candidate.year !== null && Math.abs(query.year - best.candidate.year) >= 2;
  const titled = best.exact || (best.titleScore >= 0.85 && best.yearScore === 1);
  // Sem ano local não há como separar homônimos: só o único título exato vincula sozinho.
  const unambiguous =
    query.year !== null || (best.exact && ranked.filter((entry) => entry.exact).length === 1);
  if (
    best.score >= AUTO_SCORE - EPSILON &&
    titled &&
    unambiguous &&
    !yearMismatch &&
    best.score - (second?.score ?? 0) >= MARGIN - EPSILON
  ) {
    return { status: 'MATCHED', best: best.candidate, alternatives };
  }
  const status = alternatives.length ? 'AMBIGUOUS' : 'NOT_FOUND';
  return { status, best: status === 'AMBIGUOUS' ? best.candidate : null, alternatives };
}
