import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionKey, setupStatusKey, useLogout } from '@/features/auth/session';
import { AuthGate } from './guards';

function Login() {
  const from = (useLocation().state as { from?: string } | null)?.from;
  return <p>login, volta para {from ?? 'o início'}</p>;
}

function Protected() {
  const logout = useLogout();
  return (
    <button type="button" onClick={() => logout.mutate()}>
      Sair
    </button>
  );
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(setupStatusKey, { needsSetup: false });
  client.setQueryData(sessionKey, { id: '1' });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AuthGate />}>
            <Route path="/admin/libraries" element={<Protected />} />
          </Route>
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

afterEach(() => vi.unstubAllGlobals());

describe('AuthGate', () => {
  it('depois de "Sair", o próximo login não herda a página de quem saiu', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    renderAt('/admin/libraries');
    act(() => screen.getByRole('button', { name: 'Sair' }).click());
    expect(await screen.findByText('login, volta para o início')).toBeInTheDocument();
  });

  it('sessão expirada preserva a página para depois do login', async () => {
    const client = renderAt('/admin/libraries');
    act(() => {
      client.setQueryData(sessionKey, null);
    });
    expect(await screen.findByText('login, volta para /admin/libraries')).toBeInTheDocument();
  });
});
