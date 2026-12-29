import { normalizeSearchText } from '@nexora/shared';

export interface Candidate {
  id: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
}

export type Match = { status: 'MATCHED'; id: number } | { status: 'AMBIGUOUS' } | { status: 'NOT_FOUND' };

/** Comparação de títulos: sem acentos, caixa nem pontuação. */
export const matchKey = (value: string) =>
  normalizeSearchText(value)
    .replace(/&/g, ' e ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Só vincula sozinho quando há um único título exato (com o ano, se conhecido). `complete` diz se
 * todos os resultados da busca foram lidos: sem isso, não há como afirmar que o candidato é único.
 */
export function pickMatch(
  candidates: Candidate[],
  wanted: { title: string; year: number | null },
  complete: boolean,
): Match {
  const key = matchKey(wanted.title);
  const exact = new Set(
    candidates
      .filter((c) => matchKey(c.title) === key || (c.originalTitle !== null && matchKey(c.originalTitle) === key))
      .filter((c) => wanted.year === null || c.year === wanted.year)
      .map((c) => c.id),
  );
  if (!key || !exact.size) return { status: 'NOT_FOUND' };
  if (exact.size > 1 || !complete) return { status: 'AMBIGUOUS' };
  return { status: 'MATCHED', id: [...exact][0]! };
}

const PERSONAL = /^(vid|img|mov|dsc|pxl|mvi|gopr|whatsapp video|screen ?record(ing)?|gravacao|video sem titulo|video)\b/;

/**
 * Nome com cara de gravação própria (câmera, celular, captura de tela): não é enviado ao TMDB
 * automaticamente. A busca manual continua disponível.
 */
export function looksPersonal(title: string): boolean {
  const key = matchKey(title.replace(/_/g, ' '));
  if (!key) return true;
  // Só data/hora. Um número curto pode ser o próprio título ("1917").
  if (/^[\d ]+$/.test(key)) return key.replace(/ /g, '').length > 4;
  return PERSONAL.test(key) && (/\d/.test(key) || /^(video sem titulo|screen|gravacao|whatsapp)/.test(key));
}
