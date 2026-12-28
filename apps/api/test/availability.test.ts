import { availabilityOf, preferredVersionId } from '@nexora/catalog';
import { describe, expect, it } from 'vitest';

const file = (availability: 'AVAILABLE' | 'UNAVAILABLE', bitrate: number | null = null) => ({
  availability,
  bitrate: bitrate === null ? null : BigInt(bitrate),
});

describe('disponibilidade e versão preferida', () => {
  it('basta um arquivo disponível', () => {
    expect(availabilityOf([file('UNAVAILABLE'), file('AVAILABLE')])).toBe('AVAILABLE');
    expect(availabilityOf([file('UNAVAILABLE')])).toBe('UNAVAILABLE');
    expect(availabilityOf([])).toBe('UNAVAILABLE');
  });

  it('prioriza disponibilidade, depois altura e bitrate', () => {
    const versions = [
      { id: '720', height: 720, files: [file('AVAILABLE', 9000)] },
      { id: '1080-baixo', height: 1080, files: [file('AVAILABLE', 2000)] },
      { id: '1080-alto', height: 1080, files: [file('AVAILABLE', 8000)] },
      { id: '4k-ausente', height: 2160, files: [file('UNAVAILABLE', 20000)] },
    ];
    expect(preferredVersionId(versions)).toBe('1080-alto');
    expect(preferredVersionId([])).toBeNull();
  });
});
