/** Valores de catálogo que o TMDB pode preencher. Datas como AAAA-MM-DD. */
export type FieldValue = string | number | string[] | null;
export type Fields = Record<string, FieldValue>;

export interface Snapshot {
  /** Como estava antes de o TMDB gravar. */
  original: Fields;
  /** O que o TMDB gravou. */
  applied: Fields;
}

const empty = (value: FieldValue | undefined) =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

export const sameValue = (a: FieldValue | undefined, b: FieldValue | undefined) =>
  Array.isArray(a) && Array.isArray(b)
    ? JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
    : (a ?? null) === (b ?? null);

/** Devolve o valor anterior a cada campo que continua como o TMDB deixou; edições posteriores ficam. */
export function revertFields<T extends Fields>(current: T, snapshot: Snapshot | null): T {
  const result: Fields = { ...current };
  for (const [name, applied] of Object.entries(snapshot?.applied ?? {})) {
    if (name in result && sameValue(result[name], applied)) result[name] = snapshot!.original[name] ?? null;
  }
  return result as T;
}

export interface ApplyOptions {
  /** Campos editados à mão: nunca mudam. */
  locked: readonly string[];
  /** Vínculo escolhido pelo usuário: substitui também o que já estava preenchido. */
  manual: boolean;
  /** Campos que o TMDB sempre substitui (ex.: título vindo do nome do arquivo). */
  replace?: readonly string[];
}

export function applyFields<T extends Fields>(
  current: T,
  remote: Fields,
  { locked, manual, replace = ['title', 'originalTitle'] }: ApplyOptions,
): { values: T; original: Fields; applied: Fields } {
  const values: Fields = { ...current };
  const original: Fields = {};
  const applied: Fields = {};
  for (const name of Object.keys(current)) {
    const next = remote[name];
    if (locked.includes(name) || empty(next)) continue;
    if (!manual && !replace.includes(name) && !empty(current[name])) continue;
    if (sameValue(current[name], next)) continue;
    values[name] = next!;
    applied[name] = next!;
    original[name] = current[name] ?? null;
  }
  return { values: values as T, original, applied };
}
