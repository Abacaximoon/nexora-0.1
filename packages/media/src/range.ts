export type RangeResult =
  | { type: 'full' }
  | { type: 'partial'; start: number; end: number }
  | { type: 'invalid' };

/** Uma única faixa de bytes. Unidades desconhecidas são ignoradas; malformadas viram 416. */
export function parseRange(header: string | undefined, size: number): RangeResult {
  if (header === undefined) return { type: 'full' };
  const unit = /^\s*bytes\s*=\s*(.*?)\s*$/i.exec(header);
  if (!unit) return { type: 'full' };
  const match = /^(\d*)-(\d*)$/.exec(unit[1]!);
  if (!match || (!match[1] && !match[2]) || size <= 0) return { type: 'invalid' };
  const [, first, last] = match;

  if (!first) {
    const suffix = Number(last);
    if (suffix <= 0) return { type: 'invalid' };
    return { type: 'partial', start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(first);
  const end = last ? Math.min(Number(last), size - 1) : size - 1;
  if (start >= size || (last && Number(last) < start)) return { type: 'invalid' };
  return { type: 'partial', start, end };
}
