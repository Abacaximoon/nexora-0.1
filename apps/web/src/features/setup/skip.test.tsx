import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupGate } from '@/app/guards';
import { createQueryClient } from '@/app/queryClient';
import { sessionKey, setupStatusKey } from '@/features/auth/session';
import type { SetupStatus } from '@/lib/types';
import SetupPage from '@/pages/SetupPage';

/** Dados sintéticos. */
const PENDING: SetupStatus = {
  needsSetup: true,
  serverName: null,
  language: null,
  version: '0.0.0',
  versionName: 'Nexora teste',
  defaultUiVariant: 'MINIMAL',
};
const CONFIGURED: SetupStatus = { ...PENDING, needsSetup: false, serverName: 'Nexora' };
const SKIPPED = {
  user: { id: 'u', name: 'Teste', permissions: [] },
  credentials: { email: 'teste@example.invalid', password: 'senha-sintetica-123' },
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const button = () => screen.queryByRole('button', { name: /Pular configuração/ });

function show(status: SetupStatus, skipResponse: () => Response = () => json(SKIPPED, 201)) {
  let configured = false;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/setup/skip' && init?.method === 'POST') {
      const response = skipResponse();
      configured = response.ok;
      return response;
    }
    return json(configured ? CONFIGURED : status);
  });
  vi.stubGlobal('fetch', fetch);
  const client = createQueryClient();
  // Lido há um minuto, como quem demorou nas boas-vindas: um novo observador relê o status.
  client.setQueryData(setupStatusKey, status, { updatedAt: Date.now() - 60_000 });
  client.setQueryData(sessionKey, null);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/setup']}>
        <Routes>
          <Route element={<SetupGate />}>
            <Route path="/setup" element={<SetupPage />} />
          </Route>
          <Route path="/" element={<p>início do app</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, fetch };
}

// O jsdom não implementa a rolagem que o assistente faz ao trocar de etapa.
beforeEach(() => vi.stubGlobal('scrollTo', vi.fn()));
afterEach(() => vi.unstubAllGlobals());

describe('pular configuração (modo de teste)', () => {
  it.each([undefined, false])('não aparece quando skipAvailable é %s', (skipAvailable) => {
    show({ ...PENDING, skipAvailable });
    expect(screen.getByRole('heading', { level: 1, name: /Boas-vindas ao Nexora/ })).toBeInTheDocument();
    expect(button()).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Modo de teste' })).not.toBeInTheDocument();
  });

  it('mostra a senha uma única vez e só entra quando a pessoa pede', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { client, fetch } = show({ ...PENDING, skipAvailable: true });
    fireEvent.click(button()!);

    expect(await screen.findByLabelText('Senha de teste')).toHaveValue('senha-sintetica-123');
    expect(screen.getByLabelText('E-mail de teste')).toHaveValue('teste@example.invalid');
    expect(screen.getByText(/a senha não será mostrada novamente/)).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/setup/skip', expect.objectContaining({ method: 'POST', body: undefined }));

    // Uma releitura (reconexão, por exemplo) já diz "configurado", mas a tela com a senha continua.
    await act(() => client.invalidateQueries({ queryKey: setupStatusKey }));
    await waitFor(() => expect(client.getQueryData<SetupStatus>(setupStatusKey)?.needsSetup).toBe(false));
    expect(screen.getByLabelText('Senha de teste')).toBeInTheDocument();
    expect(client.getQueryData(sessionKey)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Copiar senha' }));
    expect(await screen.findByText('Copiado: senha de teste.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('senha-sintetica-123');

    fireEvent.click(screen.getByRole('button', { name: 'Entrar no Nexora' }));
    expect(await screen.findByText('início do app')).toBeInTheDocument();
    expect(client.getQueryData(sessionKey)).toEqual(SKIPPED.user);
    // A senha não fica guardada no navegador.
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('senha-sintetica-123');
  });

  it('sem área de transferência, deixa o texto selecionado para copiar à mão', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    show({ ...PENDING, skipAvailable: true });
    fireEvent.click(button()!);
    const email = (await screen.findByLabelText('E-mail de teste')) as HTMLInputElement;

    fireEvent.click(screen.getByRole('button', { name: 'Copiar e-mail' }));
    expect(await screen.findByText(/O texto está selecionado/)).toBeInTheDocument();
    expect(email).toHaveFocus();
    expect(email.value.slice(email.selectionStart!, email.selectionEnd!)).toBe('teste@example.invalid');
  });

  it('mostra o erro da API e o assistente continua utilizável', async () => {
    show({ ...PENDING, skipAvailable: true }, () =>
      json({ error: { code: 'SETUP_SKIP_DISABLED', message: 'Modo de teste desativado.' } }, 403),
    );
    fireEvent.click(button()!);
    expect(await screen.findByRole('alert')).toHaveTextContent('Modo de teste desativado.');
    expect(button()).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: /Configuração rápida/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Administrador e servidor' })).toBeInTheDocument();
  });

  it('se o servidor já estiver configurado, sai do assistente', async () => {
    let calls = 0;
    const { fetch } = show({ ...PENDING, skipAvailable: true });
    fetch.mockImplementation(async (url: string) => {
      if (url === '/api/setup/skip') {
        calls += 1;
        return json({ error: { code: 'SETUP_ALREADY_COMPLETED', message: 'Já configurado.' } }, 409);
      }
      return json(calls ? CONFIGURED : { ...PENDING, skipAvailable: true });
    });
    fireEvent.click(button()!);
    expect(await screen.findByText('início do app')).toBeInTheDocument();
  });
});
