import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { TmdbItemState } from '@/lib/types';
import { mediaDetail } from './fixtures';
import { TmdbItemPanel } from './TmdbItemPanel';

afterEach(() => vi.unstubAllGlobals());

const state = (extra: Partial<TmdbItemState> = {}): TmdbItemState => ({
  status: 'MATCHED',
  tmdbId: 1,
  mediaType: 'movie',
  manual: false,
  fetchedAt: null,
  error: null,
  ...extra,
});

const setup = (tmdb: TmdbItemState) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <TmdbItemPanel media={mediaDetail({ tmdb })} />
      </TooltipProvider>
    </QueryClientProvider>,
  );

const button = (name: string) => screen.getByRole('button', { name });

describe('dados do TMDB na obra', () => {
  it('sem credencial ou consentimento, explica o bloqueio e mantém Desvincular', () => {
    setup(state({ ready: false }));
    for (const name of ['Procurar no TMDB', 'Atualizar dados']) {
      expect(button(name)).toBeDisabled();
      expect(button(name)).toHaveAccessibleDescription(/administrador.*credencial.*Administração › Metadados/);
    }
    expect(button('Desvincular')).toBeEnabled();
  });

  it('libera as ações quando o TMDB está pronto', () => {
    setup(state({ ready: true }));
    expect(button('Procurar no TMDB')).toBeEnabled();
    expect(button('Atualizar dados')).toBeEnabled();
    expect(screen.queryByText(/Administração › Metadados/)).toBeNull();
  });

  it('não envia o ano quando o campo é apagado', async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL) => new Response('{"results":[]}', { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    setup(state({ ready: true }));
    fireEvent.click(button('Procurar no TMDB'));
    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '' } });
    fireEvent.click(button('Buscar'));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    const url = new URL(String(fetch.mock.calls[0]![0]), 'http://nexora.test');
    expect(url.pathname).toBe('/api/media/m/tmdb/search');
    expect([...url.searchParams.keys()]).toEqual(['query']);
  });
});