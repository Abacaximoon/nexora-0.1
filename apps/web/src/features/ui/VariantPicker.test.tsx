import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionKey, setupStatusKey, useSession } from '@/features/auth/session';
import { usePreferences } from '@/features/auth/usePreferences';
import { SettingsPage } from '@/pages/SettingsPage';
import type { SessionUser } from '@/lib/types';

/** Usuário sintético. */
const user = (override: 'MINIMAL' | 'BETA' | null): SessionUser => ({
  id: '1',
  name: 'Teste',
  email: 'teste@example.com',
  role: { id: 'r', name: 'Usuário' },
  permissions: [],
  avatarUrl: null,
  preferences: {
    language: 'pt-BR',
    theme: 'dark',
    accentColor: '#397BFF',
    reduceMotion: false,
    coverSize: 'medium',
    defaultLibraryId: null,
    hideEmptySystemLibrary: false,
    duplicatePolicy: 'REVIEW',
    uiVariant: override ?? 'MINIMAL',
    uiVariantOverride: override,
  },
});

function Harness() {
  const { data } = useSession();
  usePreferences(data);
  return data ? <SettingsPage /> : null;
}

afterEach(() => vi.unstubAllGlobals());

describe('seletor de interface', () => {
  it('salva a escolha, aplica na hora e permite voltar ao padrão do servidor', async () => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const { uiVariant } = JSON.parse(init.body as string) as { uiVariant: 'BETA' | null };
      return new Response(JSON.stringify({ user: user(uiVariant) }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetch);
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    client.setQueryData(sessionKey, user(null));
    client.setQueryData(setupStatusKey, { needsSetup: false, defaultUiVariant: 'MINIMAL' });
    render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('radio', { name: 'Seguir o padrão do servidor' })).toBeChecked();
    // Mesma prévia e mesma descrição; só o nome e a marcação mudam.
    const card = (name: string) => screen.getByRole('radio', { name }).closest('label')!;
    const preview = (name: string) => card(name).querySelector('[data-ui]')!.outerHTML;
    for (const name of ['Minimalista', 'Beta']) {
      expect(screen.getByRole('radio', { name })).toHaveAccessibleDescription(/^Menu lateral/);
    }
    expect(preview('Beta')).toBe(preview('Minimalista'));
    fireEvent.click(screen.getByRole('radio', { name: 'Beta' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Beta' })).toBeChecked());
    expect(fetch).toHaveBeenLastCalledWith('/api/auth/preferences', expect.objectContaining({ method: 'PATCH' }));
    expect(fetch.mock.calls.at(-1)![1].body).toBe('{"uiVariant":"BETA"}');
    // O tema é um só: a escolha é gravada, mas o documento não muda de desenho.
    expect(document.documentElement.dataset.ui).toBe('minimal');

    fireEvent.click(screen.getByRole('radio', { name: 'Seguir o padrão do servidor' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Seguir o padrão do servidor' })).toBeChecked());
    expect(fetch.mock.calls.at(-1)![1].body).toBe('{"uiVariant":null}');
  });
});

describe('preferências de aparência', () => {
  it('salva a cor de destaque e a redução de animações no perfil e aplica ao vivo', async () => {
    let current = user(null);
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      current = { ...current, preferences: { ...current.preferences, ...(JSON.parse(init.body as string) as object) } };
      return new Response(JSON.stringify({ user: current }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetch);
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    client.setQueryData(sessionKey, current);
    client.setQueryData(setupStatusKey, { needsSetup: false, defaultUiVariant: 'MINIMAL' });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Harness />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Verde' }));
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#32D296'));
    fireEvent.click(screen.getByRole('switch', { name: /Reduzir animações/ }));
    await waitFor(() => expect(document.documentElement.dataset.reduceMotion).toBe('true'));
    expect(fetch.mock.calls.map(([, init]) => init.body)).toEqual(['{"accentColor":"#32D296"}', '{"reduceMotion":true}']);
  });
});