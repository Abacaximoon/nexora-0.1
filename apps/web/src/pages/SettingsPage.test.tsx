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
    accentColor: '#ECEAE4',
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

describe('preferências de aparência', () => {
  it('salva a cor de destaque e a redução de animações no perfil e aplica ao vivo', async () => {
    let current = user(null);
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (url !== '/api/auth/preferences') return new Response('[]', { status: 200 });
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
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#9CCB9A'));
    fireEvent.click(screen.getByRole('switch', { name: /Reduzir animações/ }));
    await waitFor(() => expect(document.documentElement.dataset.reduceMotion).toBe('true'));
    expect(fetch.mock.calls.filter(([url]) => url === '/api/auth/preferences').map(([, init]) => init.body)).toEqual(['{"accentColor":"#9CCB9A"}', '{"reduceMotion":true}']);
  });
});

describe('conta', () => {
  const show = (reply: (url: string, init: RequestInit) => Response) => {
    const fetch = vi.fn(async (url: string, init: RequestInit) => reply(url, init));
    vi.stubGlobal('fetch', fetch);
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    client.setQueryData(sessionKey, user(null));
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Harness />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return fetch;
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('só envia a troca de senha quando os três campos estão certos', async () => {
    const fetch = show((url) => (url === '/api/auth/password' ? new Response(null, { status: 204 }) : new Response('[]', { status: 200 })));
    const sent = () => fetch.mock.calls.filter(([url]) => url === '/api/auth/password');
    type('Senha atual', 'senha-antiga-1');
    type('Nova senha', 'senha-nova-22');
    type('Repita a nova senha', 'outra');
    fireEvent.click(screen.getByRole('button', { name: 'Trocar senha' }));
    expect(screen.getByText('As senhas não são iguais.')).toBeInTheDocument();
    expect(sent()).toHaveLength(0);

    type('Repita a nova senha', 'senha-nova-22');
    fireEvent.click(screen.getByRole('button', { name: 'Trocar senha' }));
    expect(await screen.findByText(/Senha trocada/)).toBeInTheDocument();
    expect(sent()[0]![1].body).toBe('{"currentPassword":"senha-antiga-1","newPassword":"senha-nova-22"}');
    expect(screen.getByLabelText('Senha atual')).toHaveValue('');
  });

  it('desconecta outro aparelho, mas nunca oferece encerrar o atual', async () => {
    const session = (id: string, current: boolean) => ({ id, current, deviceName: `Aparelho ${id}`, ipAddress: null, userAgent: null, createdAt: '2026-01-01T00:00:00Z', lastSeenAt: '2026-01-01T00:00:00Z' });
    const fetch = show((_url, init) => (init.method === 'DELETE' ? new Response(null, { status: 204 }) : new Response(JSON.stringify([session('a', true), session('b', false)]), { status: 200 })));
    fireEvent.click(await screen.findByRole('button', { name: 'Desconectar Aparelho b' }));
    expect(screen.queryByRole('button', { name: 'Desconectar Aparelho a' })).not.toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/auth/sessions/b', expect.objectContaining({ method: 'DELETE' })));
  });
});
