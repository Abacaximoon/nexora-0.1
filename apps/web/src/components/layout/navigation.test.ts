import { describe, expect, it } from 'vitest';
import { quickLinks } from './navigation';

describe('atalhos do celular', () => {
  it('respeitam a permissão', () => {
    expect(quickLinks(() => false).map((link) => link.to)).toEqual(['/']);
    expect(quickLinks(() => true).map((link) => link.to)).toEqual(['/', '/explore', '/favorites']);
  });
});
