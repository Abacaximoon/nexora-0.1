import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ToastProvider } from '@/components/ui/toast';
import { sessionKey, setupStatusKey } from '@/features/auth/session';
import { librariesKey } from '@/features/libraries/queries';
import { UploadContext } from '@/features/uploads/context';
import type { HomeSection, MediaCardData } from '@/lib/types';
import MinimalHome from './MinimalHome';
import { isResuming, isSearchShortcut, minutesLeft, pendingSetup, splitFeatured } from './logic';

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

describe('lógica da Minimalista', () => {
  it('destaca o que está sendo visto e tira a obra da fileira de origem', () => {
    const watching = card('ep', { mediaItemId: 'a', type: 'EPISODE', progressPercent: 40 });
    const recent = section('recentlyAdded', [card('a'), card('b')]);
    const { featured, rest } = splitFeatured([section('continueWatching', [watching, card('d')]), recent]);
    expect(featured?.id).toBe('ep');
    expect(rest.map((entry) => entry.items.map((item) => item.id))).toEqual([['d'], ['a', 'b']]);
  });

  it('sem nada em andamento, destaca a chegada mais recente disponível', () => {
    const sections = [section('recentlyAdded', [card('b', { availability: 'UNAVAILABLE' }), card('c')])];
    expect(splitFeatured(sections).featured?.id).toBe('c');
    expect(splitFeatured([section('movies', [card('x')])])).toMatchObject({ featured: null, rest: [{ id: 'movies' }] });
  });

  it('calcula o tempo que falta', () => {
    expect(minutesLeft(card('a', { runtimeMinutes: 100, progressPercent: 75 }))).toBe(25);
    expect(minutesLeft(card('a', { progressPercent: 75 }))).toBeNull();
    expect(isResuming(card('a', { progressPercent: 97 }))).toBe(false);
  });

  it('só lista pendências confirmadas', () => {
    expect(pendingSetup({})).toEqual([]);
    expect(pendingSetup({ locations: 0, inbox: 2 }).map((item) => item.id)).toEqual(['storage', 'inbox']);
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
          <UploadContext.Provider value={{ manager: null as never, openSend, openCenter: vi.fn(), openFiles: vi.fn(), openFolder: vi.fn() }}>
            <MemoryRouter>
              <MinimalHome />
            </MemoryRouter>
          </UploadContext.Provider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { openSend };
}

describe('Home Minimalista', () => {
  it('no primeiro acesso, oferece só ações permitidas e abre o envio real', async () => {
    const { openSend } = renderHome([], ['library.view', 'media.upload']);
    expect(await screen.findByRole('heading', { name: 'Boas-vindas ao Servidor de teste, Pessoa' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Criar biblioteca' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Usar diretório existente' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Arraste vídeos ou pastas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar arquivos' }));
    expect(openSend).toHaveBeenCalledTimes(2);
  });

  it('com conteúdo, mostra a obra em andamento com o tempo que falta, sem carrossel', async () => {
    renderHome(
      [section('continueWatching', [card('a', { runtimeMinutes: 90, progressPercent: 50 })]), section('recentlyAdded', [card('b')])],
      ['library.view', 'playback.watch'],
    );
    const top = await screen.findByRole('region', { name: 'Continue assistindo' });
    expect(top).toHaveTextContent('Obra a');
    expect(top).toHaveTextContent('Faltam 45 min');
    expect(screen.getByRole('link', { name: 'Continuar' })).toHaveAttribute('href', '/watch/media/a');
    expect(screen.queryByRole('button', { name: /destaque/ })).not.toBeInTheDocument();
  });
});
