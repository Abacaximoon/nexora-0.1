import type { CommunityRating } from '@/lib/types';

/** O TVmaze não informa quantos votaram: sem contagem, nada é mostrado. */
export function ratingLabel({ average, votes, source }: CommunityRating) {
  const score = `${source === 'tvmaze' ? 'TVmaze' : 'TMDB'} ${average.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}/10`;
  return votes == null ? score : `${score} (${votes.toLocaleString('pt-BR')} ${votes === 1 ? 'voto' : 'votos'})`;
}
