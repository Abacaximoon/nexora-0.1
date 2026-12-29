import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { ToastProvider } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { sessionKey, setupStatusKey } from '@/features/auth/session';
import { librariesKey } from '@/features/libraries/queries';
import { UploadContext } from '@/features/uploads/context';
import type { HomeSection, Library, MediaCardData, UiVariant } from '@/lib/types';

/** Dados sintéticos para os testes das duas interfaces. */
export const card = (id: string, extra: Partial<MediaCardData> = {}): MediaCardData => ({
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

export const section = (id: string, items: MediaCardData[]): HomeSection => ({ id, title: id, layout: 'POSTER', items });

export const testLibrary = (id: string, extra: Partial<Library> = {}) =>
  ({ id, name: `Biblioteca ${id}`, type: 'MOVIE', isSystem: false, itemCount: 0, folders: [], icon: null, ...extra }) as Library;

export interface AppOptions {
  permissions?: string[];
  variant?: UiVariant;
  sections?: HomeSection[];
  libraries?: Library[];
  path?: string;
  /** Responde no lugar do servidor sintético padrão. */
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
}

export function renderApp(ui: ReactNode, options: AppOptions = {}) {
  const { permissions = ['library.view'], variant = 'MINIMAL', sections = [], libraries = [], path = '/' } = options;
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal(
    'fetch',
    options.fetch ??
      vi.fn(async (url: string) => {
      const body = url.startsWith('/api/home')
        ? { sections }
        : url.startsWith('/api/inbox')
          ? { items: [], total: 0 }
          : url.startsWith('/api/libraries')
            ? libraries
            : [];
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(sessionKey, {
    id: '1',
    name: 'Pessoa Teste',
    email: 'pessoa@example.com',
    role: { id: 'r', name: 'Usuário' },
    avatarUrl: null,
    permissions,
    preferences: { reduceMotion: false, uiVariant: variant, uiVariantOverride: variant },
  });
  client.setQueryData(setupStatusKey, { needsSetup: false, serverName: 'Servidor de teste', defaultUiVariant: 'MINIMAL' });
  client.setQueryData(librariesKey, libraries);
  const openSend = vi.fn();
  const manager = { subscribe: () => () => undefined, getSnapshot: () => [] };
  const result = render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TooltipProvider>
          <UploadContext.Provider
            value={{ manager: manager as never, openSend, openCenter: vi.fn(), openFiles: vi.fn(), openFolder: vi.fn() }}
          >
            <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
          </UploadContext.Provider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...result, openSend, client };
}
