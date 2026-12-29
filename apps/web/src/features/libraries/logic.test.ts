import { describe, expect, it } from 'vitest';
import type { Library } from '@/lib/types';
import { batchBody, homeLibraries, hueFrom, moveId, placeBefore, rangeSelection, resolveDefaultLibrary, sortLibraries } from './logic';

/** Bibliotecas sintéticas. */
const lib = (id: string, extra: Partial<Library> = {}) => ({ id, name: id, isSystem: false, itemCount: 0, ...extra }) as Library;
const system = lib('sys', { isSystem: true });
const all = [lib('a'), system, lib('b')];
const ids = (list: Library[]) => list.map((item) => item.id);

describe('bibliotecas', () => {
  it('matiz do cartão: estável e entre azul e roxo', () => {
    expect(hueFrom('Obra')).toBe(hueFrom('Obra'));
    expect(hueFrom('Outra obra')).toBeGreaterThanOrEqual(205);
    expect(hueFrom('Outra obra')).toBeLessThan(295);
  });

  it('padrão: escolha válida ou a do sistema', () => {
    expect(resolveDefaultLibrary(all, 'b')?.id).toBe('b');
    expect(resolveDefaultLibrary(all, null)?.id).toBe('sys');
    expect(resolveDefaultLibrary(all, 'apagada')?.id).toBe('sys');
  });

  it('ordem: personalizada primeiro, novas depois e sistema no fim', () => {
    expect(ids(sortLibraries(all, []))).toEqual(['a', 'b', 'sys']);
    expect(ids(sortLibraries(all, ['sys', 'b', 'apagada']))).toEqual(['sys', 'b', 'a']);
  });

  it('Home oculta o sistema só quando vazio e a preferência pede', () => {
    expect(ids(homeLibraries(all, true))).toEqual(['a', 'b']);
    expect(ids(homeLibraries(all, false))).toContain('sys');
    expect(ids(homeLibraries([lib('sys', { isSystem: true, itemCount: 3 })], true))).toEqual(['sys']);
  });

  it('reordena por passo e por arraste', () => {
    expect(moveId(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveId(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    expect(placeBefore(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(placeBefore(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
  });

  it('seleção por intervalo nos dois sentidos', () => {
    expect(rangeSelection(['a', 'b', 'c'], 'c', 'b')).toEqual(['b', 'c']);
    expect(rangeSelection(['a', 'b'], 'fora', 'b')).toEqual(['b']);
  });

  it('edição em lote envia só os campos marcados; vazio limpa', () => {
    const off = { enabled: false, value: '' };
    expect(batchBody({ year: off, contentRating: off, overview: off }).body).toBeNull();
    expect(batchBody({ year: { enabled: true, value: '1999' }, contentRating: { enabled: true, value: ' ' }, overview: off }).body).toEqual({
      year: 1999,
      contentRating: null,
    });
    expect(batchBody({ year: { enabled: true, value: '12' }, contentRating: off, overview: off }).yearError).toBeTruthy();
  });
});
