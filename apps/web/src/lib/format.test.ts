import { describe, expect, it } from 'vitest';
import { formatBytes, formatDuration } from './format';

describe('formatBytes', () => {
  it('usa unidades binárias e vírgula decimal', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1,5 KB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5 GB');
  });

  it('não inventa valores ausentes', () => {
    expect(formatBytes(null)).toBe('Indisponível');
    expect(formatBytes(-1)).toBe('Indisponível');
  });
});

describe('formatDuration', () => {
  it('mostra as duas maiores unidades', () => {
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(3660)).toBe('1h 1min');
    expect(formatDuration(90_000)).toBe('1d 1h');
    expect(formatDuration(undefined)).toBe('Indisponível');
  });
});
