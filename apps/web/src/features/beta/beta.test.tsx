import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { quickLinks } from '@/components/layout/navigation';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ToastProvider } from '@/components/ui/toast';
import { sessionKey, setupStatusKey } from '@/features/auth/session';
import { librariesKey } from '@/features/libraries/queries';
import { UploadContext } from '@/features/uploads/context';
import type { HomeSection, MediaCardData } from '@/lib/types';
import BetaHome from './BetaHome';
import { hueFrom, isSearchShortcut, pendingSetup, pickFeatured } from './logic';

/** Cards e usuário sintéticos. */
const card = (id: string, extra: Partial<MediaCardData> = {}): MediaCardData => ({
  id,
  type: 'MOVIE',
  title: `Obra ${id}`,
  originalTitle: null,
  year: null,
  overview: null,
  posterUrl: null,
  backdropUrl: null,
  contentRating: null,
  runtimeMinutes: null,
  genres: [],
  libraryId: 'l',
  libraryName: 'Acervo de teste',
  createdAt: '2026-01-01T00:00:00Z',
  progressPercent: null,
  isFavorite: false,
  isInWatchlist: false,
  availability: 'AVAILABLE',
  ...extra,
});

const section = (id: string, items: MediaCardData[]): HomeSection => ({ id, title: id, layout: 'POSTER', items });

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('lógica da Beta', () => {
  it('escolhe destaques reais sem repetir obra, ignorando indisponíveis e priorizando imagem de fundo', () => {
    const result = pickFeatured([
      section('movies', [card('c', { backdropUrl: '/c.jpg' })]),
      section('recentlyAdded', [card('a'), card('b', { availability: 'UNAVAILABLE' }), card('c', { backdropUrl: '/c.jpg' })]),
      section('continueWatching', [card('ep', { mediaItemId: 'a', type: 'EPISODE' })]),
    ]);
    expect(result.map((item) => item.id)).toEqual(['c', 'ep']);
  });

  it('gera matiz estável entre azul e roxo', () => {
    expect(hueFrom('Obra')).toBe(hueFrom('Obra'));
    expect(hueFrom('Outra obra')).toBeGreaterThanOrEqual(205);
    expect(hueFrom('Outra obra')).toBeLessThan(295);
  });

  it('só lista pendências confirmadas', () => {
    expect(pendingSetup({ media: 0 }).map((item) => item.id)).toEqual(['media']);
    expect(pendingSetup({ locations: 0, libraries: 0, media: 0, inbox: 2 }).map((item) => item.id)).toEqual([
      'storage',
      'library',
      'media',
      'inbox',
    ]);
  });

  it('abre a busca por "/" ou Ctrl+K, mas não enquanto se digita', () => {
    const results: boolean[] = [];
    const listener = (event: KeyboardEvent) => results.push(isSearchShortcut(event));
    window.addEventListener('keydown', listener);
    const input = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(document.body, { key: '/' });
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    fireEvent.keyDown(input, { key: '/' });
    fireEvent.keyDown(document.body, { key: 'a' });
    window.removeEventListener('keydown', listener);
    input.remove();
    expect(results).toEqual([true, true, false, false]);
  });

  it('atalhos do celular respeitam a permissão', () => {
    expect(quickLinks(() => false).map((link) => link.to)).toEqual(['/']);
    expect(quickLinks(() => true).map((link) => link.to)).toEqual(['/', '/explore', '/favorites']);
  });
});

function renderHome(sections: HomeSection[], permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(sessionKey, {
    id: '1',
    name: 'Pessoa Teste',
    permissions,
    preferences: { reduceMotion: false },
  });
  client.setQueryData(setupStatusKey, { needsSetup: false, serverName: 'Servidor de teste' });
  client.setQueryData(librariesKey, []);
  const openSend = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const body = url.startsWith('/api/home') ? { sections } : url.startsWith('/api/inbox') ? { items: [], total: 0 } : [];
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TooltipProvider>
          <UploadContext.Provider value={{ manager: null as never, openSend, openCenter: vi.fn() }}>
            <MemoryRouter>
              <BetaHome />
            </MemoryRouter>
          </UploadContext.Provider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { openSend };
}

describe('Home Beta', () => {
  it('no primeiro acesso, oferece só ações permitidas e abre o envio real', async () => {
    const { openSend } = renderHome([], ['library.view', 'media.upload']);
    expect(await screen.findByRole('heading', { name: 'Boas-vindas ao Servidor de teste, Pessoa' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Criar biblioteca' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Usar diretório existente' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Arraste vídeos ou pastas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar arquivos' }));
    expect(openSend).toHaveBeenCalledTimes(2);
  });

  it('com conteúdo, mostra o destaque e permite trocar e pausar a rotação', async () => {
    renderHome([section('recentlyAdded', [card('a'), card('b')])], ['library.view', 'playback.watch']);
    expect(await screen.findByRole('group', { name: '1 de 2' })).toHaveTextContent('Obra a');
    expect(screen.getByRole('link', { name: 'Assistir' })).toHaveAttribute('href', '/watch/media/a');

    fireEvent.click(screen.getByRole('button', { name: 'Próximo destaque' }));
    expect(screen.getByRole('group', { name: '2 de 2' })).toHaveTextContent('Obra b');

    fireEvent.click(screen.getByRole('button', { name: 'Pausar rotação dos destaques' }));
    vi.useFakeTimers();
    act(() => void vi.advanceTimersByTime(20_000));
    expect(screen.getByRole('group', { name: '2 de 2' })).toBeInTheDocument();
  });
});
