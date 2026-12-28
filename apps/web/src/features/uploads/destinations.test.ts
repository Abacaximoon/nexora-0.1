import { describe, expect, it } from 'vitest';
import { resolveDestination, type LibraryLike } from './destinations';

/** Bibliotecas sintéticas. */
const lib = (id: string, extra: Partial<LibraryLike> = {}) => ({ id, name: `Lib ${id}`, ...extra }) as LibraryLike;
const libraries = [lib('card'), lib('route'), lib('pref'), lib('sys', { isSystem: true, name: 'Não classificados' })];
const base = { libraries, explicitId: null, routeId: null, preferredId: null };
const chosen = (input: Partial<Parameters<typeof resolveDestination>[0]>) => {
  const result = resolveDestination({ ...base, ...input });
  return result.ok ? result.destination.libraryId : 'blocked';
};

describe('resolveDestination', () => {
  it('segue a prioridade cartão > rota > preferência > sistema, em modo auto', () => {
    expect(chosen({ explicitId: 'card', routeId: 'route', preferredId: 'pref' })).toBe('card');
    expect(chosen({ routeId: 'route', preferredId: 'pref' })).toBe('route');
    expect(chosen({ preferredId: 'pref' })).toBe('pref');
    expect(chosen({})).toBe('sys');
    expect(resolveDestination(base)).toMatchObject({ ok: true, destination: { mode: 'auto', libraryName: 'Não classificados' } });
  });

  it('nunca desvia um destino explícito sem acesso', () => {
    expect(chosen({ explicitId: 'x', preferredId: 'pref' })).toBe('blocked');
    expect(chosen({ routeId: 'x', preferredId: 'pref' })).toBe('blocked');
  });

  it('avisa quando a preferência sumiu ou não há biblioteca do sistema', () => {
    const stale = resolveDestination({ ...base, preferredId: 'x' });
    expect(stale).toMatchObject({ ok: true, destination: { libraryId: 'sys' } });
    expect(stale.ok && stale.notice).toBeTruthy();
    const none = resolveDestination({ ...base, libraries: [lib('a')] });
    expect(none).toMatchObject({ ok: true, destination: { libraryId: null, mode: 'inbox' } });
    expect(none.ok && none.notice).toBeTruthy();
  });

  it('sem a lista, mantém o destino pedido para o servidor validar', () => {
    expect(chosen({ libraries: null, explicitId: 'card' })).toBe('card');
    expect(chosen({ libraries: null, preferredId: 'pref' })).toBe('pref');
  });
});