import type { Library } from '@/lib/types';

/** Biblioteca padrão escolhida; sem escolha válida, a do sistema. */
export function resolveDefaultLibrary(libraries: Library[], defaultId: string | null | undefined): Library | undefined {
  return libraries.find((library) => library.id === defaultId) ?? libraries.find((library) => library.isSystem);
}

/** Ordem deste navegador primeiro; o restante mantém a ordem do servidor, com o sistema no fim. */
export function sortLibraries(libraries: Library[], order: string[]): Library[] {
  const rank = (library: Library) => {
    const index = order.indexOf(library.id);
    if (index >= 0) return index;
    return order.length + (library.isSystem ? 1 : 0);
  };
  return [...libraries].sort((a, b) => rank(a) - rank(b));
}

export function homeLibraries(libraries: Library[], hideEmptySystem: boolean): Library[] {
  return libraries.filter((library) => !(hideEmptySystem && library.isSystem && library.itemCount === 0));
}

export function moveId(ids: string[], id: string, delta: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return ids;
  const next = [...ids];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/** Arrastar para trás coloca antes do alvo; para a frente, depois (ocupa o lugar dele). */
export function placeBefore(ids: string[], dragged: string, target: string): string[] {
  const to = ids.indexOf(target);
  if (dragged === target || to < 0 || !ids.includes(dragged)) return ids;
  const next = ids.filter((id) => id !== dragged);
  next.splice(to, 0, dragged);
  return next;
}

export function rangeSelection(ids: string[], anchor: string, target: string): string[] {
  const from = ids.indexOf(anchor);
  const to = ids.indexOf(target);
  if (from < 0 || to < 0) return [target];
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1);
}

export interface BatchField {
  enabled: boolean;
  value: string;
}

export function batchBody(form: { year: BatchField; contentRating: BatchField; overview: BatchField }) {
  const body: { year?: number | null; contentRating?: string | null; overview?: string | null } = {};
  let yearError: string | null = null;
  if (form.year.enabled) {
    const raw = form.year.value.trim();
    const year = raw ? Number(raw) : null;
    if (year !== null && !(Number.isInteger(year) && year >= 1870 && year <= 2200)) yearError = 'Use um ano de 1870 a 2200.';
    else body.year = year;
  }
  if (form.contentRating.enabled) body.contentRating = form.contentRating.value.trim() || null;
  if (form.overview.enabled) body.overview = form.overview.value.trim() || null;
  return { body: !yearError && Object.keys(body).length ? body : null, yearError };
}

/** Matiz estável do cartão de cada biblioteca, entre azul e roxo. */
export function hueFrom(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)!) % 9973;
  return 205 + (hash % 90);
}
