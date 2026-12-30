import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import { sessionKey, setupStatusKey } from '@/features/auth/session';
import type { SetupStatus } from '@/lib/types';
import SetupPage from '@/pages/SetupPage';
import { DRAFT_KEY } from './draft';

/** Dados sintéticos. */
const STATUS: SetupStatus = {
  needsSetup: true,
  serverName: 'Servidor de teste',
  language: null,
  version: '0.0.0',
  versionName: 'Nexora teste',
  defaultUiVariant: 'MINIMAL',
  availableRoots: [],
};
const ADMIN = { name: 'Admin teste', email: 'admin@example.invalid' };
const PASSWORD = 'Senha-sintetica-123!';

function show() {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url === '/api/setup'
      ? new Response(JSON.stringify({ user: { id: 'u', name: 'Admin teste', permissions: [] } }), { status: 201 })
      : new Response(JSON.stringify(STATUS)),
  );
  vi.stubGlobal('fetch', fetch);
  const client = createQueryClient();
  client.setQueryData(setupStatusKey, STATUS);
  client.setQueryData(sessionKey, null);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SetupPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetch;
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const title = (name: string) => screen.getByRole('heading', { level: 1, name });
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const allow = () => screen.getByRole('radio', { name: 'Permitir identificação automática' });
const deny = () => screen.getByRole('radio', { name: 'Continuar sem compartilhar' });

function fillAdmin() {
  type(/^Nome( completo)?$/, ADMIN.name);
  type(/E-mail/, ADMIN.email);
  type(/^Senha$/, PASSWORD);
  type(/Confirm/, PASSWORD);
}

/** Fluxo completo até o passo de metadados. */
function reachMetadata() {
  const fetch = show();
  click(/Configuração avançada/);
  click('Avançar'); // idioma
  click('Avançar'); // servidor
  fillAdmin();
  click('Avançar'); // conta
  click('Avançar'); // diretórios
  click('Avançar'); // bibliotecas
  click('Avançar'); // organização
  expect(title('Metadados e provedores')).toBeInTheDocument();
  return fetch;
}

function sentBody(fetch: ReturnType<typeof show>) {
  const call = fetch.mock.calls.find(([url]) => url === '/api/setup')!;
  return JSON.parse(call[1]!.body as string) as { metadataConsent: boolean };
}

// O jsdom não tem rolagem nem ResizeObserver (usado pelos controles das etapas seguintes).
beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('autorização de identificação automática', () => {
  it('explica o envio, lista os provedores e não pré-seleciona nada', () => {
    const fetch = reachMetadata();
    expect(screen.getByRole('group', { name: 'Identificação automática de mídias' })).toBeInTheDocument();
    expect(allow()).not.toBeChecked();
    expect(deny()).not.toBeChecked();
    for (const name of ['AniList', 'Jikan (MyAnimeList)', 'Kitsu', 'Wikidata e Wikipédia']) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    expect(screen.getByText(/Seus arquivos de vídeo permanecerão no seu servidor/)).toBeInTheDocument();
    expect(screen.getByText(/Nunca são enviados arquivos de vídeo/)).toBeInTheDocument();
    expect(screen.getByText(/TVmaze e TMDB são opcionais/)).toBeInTheDocument();
    expect(screen.queryByText(/ainda não estão disponíveis/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pular etapa' })).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('só avança com uma escolha e leva o foco às opções', async () => {
    reachMetadata();
    click('Avançar');
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha uma das duas opções para continuar.');
    expect(title('Metadados e provedores')).toBeInTheDocument();
    await waitFor(() => expect(allow()).toHaveFocus());

    fireEvent.click(deny());
    expect(deny()).toBeChecked();
    expect(allow()).not.toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    click('Avançar');
    expect(title('Hardware e aceleração')).toBeInTheDocument();
  });

  it.each([
    [true, 'Identificação automática: Permitida'],
    [false, 'Identificação automática: Sem compartilhamento'],
  ])('resume e envia a escolha %s', async (consent, summary) => {
    const fetch = reachMetadata();
    fireEvent.click(consent ? allow() : deny());
    click('Avançar'); // metadados
    click('Avançar'); // hardware
    click('Avançar'); // transcodificação
    click('Avançar'); // aparência
    expect(screen.getByText(summary)).toBeInTheDocument();
    click('Concluir');
    await screen.findByRole('heading', { name: 'Tudo pronto' });
    expect(sentBody(fetch).metadataConsent).toBe(consent);
  });

  it('no fluxo rápido não mostra o passo e envia sem consentimento, mesmo com rascunho antigo autorizado', async () => {
    window.localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ v: 1, mode: 'quick', step: 'account', completed: [], data: { metadataConsent: true } }),
    );
    const fetch = show();
    click('Continuar de onde parei');
    fillAdmin();
    click('Avançar'); // conta
    click('Avançar'); // diretórios
    click('Avançar'); // aparência
    expect(screen.getByText(/Identificação automática:\s+sem compartilhamento/)).toBeInTheDocument();
    click('Concluir');
    await screen.findByRole('heading', { name: 'Tudo pronto' });
    expect(sentBody(fetch).metadataConsent).toBe(false);
  });
});
