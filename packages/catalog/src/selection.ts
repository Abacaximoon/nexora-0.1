export interface VersionCandidate {
  id: string;
  height: number | null;
  files: { availability: 'AVAILABLE' | 'UNAVAILABLE'; bitrate: bigint | null }[];
}

export const availabilityOf = (
  files: { availability: 'AVAILABLE' | 'UNAVAILABLE' }[],
): 'AVAILABLE' | 'UNAVAILABLE' =>
  files.some((file) => file.availability === 'AVAILABLE') ? 'AVAILABLE' : 'UNAVAILABLE';

/** Melhor qualidade disponível: maior altura, depois maior bitrate; empate mantém a mais antiga. */
export function preferredVersionId(versions: VersionCandidate[]): string | null {
  const score = (v: VersionCandidate): [number, number, number] => [
    availabilityOf(v.files) === 'AVAILABLE' ? 1 : 0,
    v.height ?? 0,
    Math.max(0, ...v.files.map((f) => Number(f.bitrate ?? 0))),
  ];
  let best: VersionCandidate | null = null;
  for (const version of versions) {
    if (!best) {
      best = version;
      continue;
    }
    const a = score(version);
    const b = score(best);
    const difference = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    if (difference > 0) best = version;
  }
  return best?.id ?? null;
}
