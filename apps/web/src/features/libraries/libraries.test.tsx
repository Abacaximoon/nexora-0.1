import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { sessionKey, setupStatusKey } from '@/features/auth/session';
import { MediaDropDock } from '@/features/media/MediaDropDock';
import { MediaGrid } from '@/features/media/MediaGrid';
import { UploadContext } from '@/features/uploads/context';
import type { Library, MediaCardData } from '@/lib/types';
import { LibraryPage } from '@/pages/LibraryPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { DeleteLibraryDialog } from './DeleteLibraryDialog';
import { LibraryGrid } from './LibraryGrid';
import { librariesKey } from './queries';

/** Dados sintéticos. */
const lib = (id: string, extra: Partial<Library> = {}): Library =>
  ({
    id,
    name: `Biblioteca ${id}`,
    type: 'MOVIE',
    icon: null,
    isSystem: false,
    itemCount: 0,
    folderCount: 0,
    folders: [],
    roleIds: [],
    description: null,
    layout: 'POSTER',
    coverAspect: '2:3',
    ...extra,
  }) as Library;

const SYSTEM = lib('sys', { name: 'Não classificados', isSystem: true, type: 'MIXED' });
const LIBS = [lib('a', { itemCount: 2 }), lib('b'), SYSTEM];

const card = (id: string): MediaCardData => ({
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
  libraryId: 'a',
  libraryName: 'Biblioteca a',
  createdAt: '2026-01-01T00:00:00Z',
  progressPercent: null,
  isFavorite: false,
  isInWatchlist: false,
  availability: 'AVAILABLE',
});

const ALL = ['library.view', 'library.manage', 'media.edit_metadata', 'media.upload'];
const PREFS = {
  uiVariant: 'MINIMAL',
  uiVariantOverride: null,
  accentColor: '#397BFF',
  reduceMotion: false,
  defaultLibraryId: null,
  hideEmptySystemLibrary: false,
  duplicatePolicy: 'REVIEW',
};

let requests: { url: string; method: string; body: unknown }[] = [];
let failure: string | null = null;
const uploads = { openSend: vi.fn(), openCenter: vi.fn(), openFiles: vi.fn(), openFolder: vi.fn() };

beforeEach(() => {
  requests = [];
  failure = null;
  localStorage.clear();
  // jsdom não tem PointerEvent: sem isto, `button` e `ctrlKey` chegariam vazios aos manipuladores.
  vi.stubGlobal('PointerEvent', class extends MouseEvent {});
  // jsdom não tem ResizeObserver, usado pelo checkbox do Radix em formulários.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      if (method !== 'GET') {
        requests.push({ url, method, body });
        if (failure) return new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: failure } }), { status: 403 });
        if (url === '/api/auth/preferences') {
          return new Response(JSON.stringify({ user: user(ALL, body) }), { status: 200 });
        }
        return new Response(null, { status: 204 });
      }
      if (url.includes('/items')) return new Response(JSON.stringify({ items: [card('1')], total: 1, totalPages: 1, page: 1 }));
      if (url.startsWith('/api/libraries/')) return new Response(JSON.stringify(LIBS.find((item) => url.endsWith(item.id))));
      if (url === '/api/libraries') return new Response(JSON.stringify(LIBS));
      if (url === '/api/auth/me') return new Response(JSON.stringify({ user: user(ALL) }));
      return new Response(JSON.stringify({}));
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function user(permissions: string[], prefs: object = {}) {
  return { id: 'u', name: 'Pessoa Teste', permissions, preferences: { ...PREFS, ...prefs } };
}

function show(node: ReactNode, { permissions = ALL, prefs = {}, path = '/' } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(sessionKey, user(permissions, prefs));
  client.setQueryData(setupStatusKey, { needsSetup: false });
  client.setQueryData(librariesKey, LIBS);
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TooltipProvider>
          <UploadContext.Provider value={{ manager: null as never, ...uploads }}>
            <MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>
          </UploadContext.Provider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return client;
}

function transfer() {
  const data = new Map<string, string>();
  return {
    get types() {
      return [...data.keys()];
    },
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: '',
    dropEffect: '',
  };
}

const target = (id: string) => document.querySelector<HTMLElement>(`[data-upload-library-id="${id}"]`)!;

describe('cartões de bibliotecas', () => {
  it('mostra destino de envio, contagem e protege a biblioteca do sistema', () => {
    show(<LibraryGrid libraries={LIBS} />);
    expect(target('a')).toHaveTextContent('2 itens');
    expect(target('sys')).toHaveTextContent('Sistema');
    expect(target('sys')).toHaveTextContent('0 itens');
    expect(target('sys').querySelector('.lucide-file-question-mark, .lucide-file-question')).not.toBeNull();
  });

  it('reordena pelo menu e guarda neste navegador', async () => {
    show(<LibraryGrid libraries={LIBS} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Ações de Biblioteca b' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mover para antes' }));
    expect(JSON.parse(localStorage.getItem('nexora.library-order.u')!)).toEqual(['b', 'a', 'sys']);
  });

  it('não oferece editar nem excluir para o sistema', async () => {
    show(<LibraryGrid libraries={LIBS} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Ações de Não classificados' }), { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: /Excluir/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: /Editar/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(/do sistema não pode ser editada/)).toBeInTheDocument();
  });

  it('exclusão com itens exige destino, envia transferTo e limpa a preferência', async () => {
    const client = show(<DeleteLibraryDialog library={LIBS[0]!} onClose={() => undefined} />, { prefs: { defaultLibraryId: 'a' } });
    expect(screen.getByRole('combobox', { name: 'Transferir itens para' })).toHaveTextContent('Não classificados');
    fireEvent.click(screen.getByRole('button', { name: 'Excluir biblioteca' }));
    await waitFor(() => expect(requests[0]).toMatchObject({ url: '/api/libraries/a?transferTo=sys', method: 'DELETE' }));
    await waitFor(() =>
      expect((client.getQueryData(sessionKey) as { preferences: { defaultLibraryId: unknown } }).preferences.defaultLibraryId).toBeNull(),
    );
  });
});

describe('mídias', () => {
  const grid = (
    <>
      <MediaGrid items={[card('1'), card('2')]} />
      <LibraryGrid libraries={LIBS} />
      <MediaDropDock />
    </>
  );

  it('arrasta a seleção para um cartão sem sair da página', async () => {
    show(grid);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Obra 1' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Obra 2' }));
    const dataTransfer = transfer();
    fireEvent.dragStart(screen.getByTestId('media-1'), { dataTransfer });
    expect(dataTransfer.types).not.toContain('Files');
    const destination = target('b');
    const over = createEvent.dragOver(destination, { dataTransfer });
    fireEvent(destination, over);
    expect(over.defaultPrevented).toBe(true);
    fireEvent.drop(destination, { dataTransfer });
    await waitFor(() =>
      expect(requests).toEqual([{ url: '/api/libraries/move', method: 'POST', body: { mediaItemIds: ['1', '2'], libraryId: 'b' } }]),
    );
  });

  it('ignora arraste de arquivos (tratado pelo envio)', () => {
    show(grid);
    const dataTransfer = transfer();
    dataTransfer.setData('Files', '');
    const over = createEvent.dragOver(target('b'), { dataTransfer });
    fireEvent(target('b'), over);
    expect(over.defaultPrevented).toBe(false);
  });

  // No Linux e no macOS o `contextmenu` vem no botão pressionado: o menu abre e o soltar cai sobre um item.
  it.each([
    ['botão direito', { button: 2 }],
    ['botão do meio', { button: 1 }],
    ['Ctrl+clique (macOS)', { button: 0, ctrlKey: true }],
  ])('soltar o %s sobre o menu recém-aberto não seleciona nada', async (_name, release) => {
    show(grid);
    fireEvent.contextMenu(screen.getByTestId('media-1'));
    fireEvent.pointerUp(await screen.findByRole('menuitem', { name: 'Selecionar' }), release);
    expect(screen.getByRole('menuitem', { name: 'Mover para…' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Selecionar Obra 1', hidden: true })).not.toBeChecked();
  });

  it.each([
    ['clique esquerdo', (item: HTMLElement) => {
      fireEvent.pointerDown(item, { button: 0 });
      fireEvent.pointerUp(item, { button: 0 });
      fireEvent.click(item);
    }],
    ['arrastar e soltar o esquerdo', (item: HTMLElement) => fireEvent.pointerUp(item, { button: 0 })],
    ['Enter', (item: HTMLElement) => fireEvent.keyDown(item, { key: 'Enter' })],
  ])('depois do botão direito, %s seleciona normalmente', async (_name, activate) => {
    show(grid);
    fireEvent.contextMenu(screen.getByTestId('media-1'));
    const item = await screen.findByRole('menuitem', { name: 'Selecionar' });
    fireEvent.pointerUp(item, { button: 2 });
    activate(item);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Selecionar Obra 1' })).toBeChecked());
  });

  it('menu de contexto move um item e mostra o erro do servidor', async () => {
    failure = 'Sem acesso à biblioteca de destino.';
    show(grid);
    fireEvent.contextMenu(screen.getByTestId('media-1'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mover para…' }));
    fireEvent.click(screen.getByRole('radio', { name: /Biblioteca b/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mover' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem acesso à biblioteca de destino.');
  });

  it('edita em lote somente os campos marcados', async () => {
    show(grid);
    screen.getByRole('checkbox', { name: 'Selecionar Obra 1' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'a', ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Editar em lote' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Alterar ano' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Ano' }), { target: { value: '2001' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aplicar' }));
    await waitFor(() =>
      expect(requests).toEqual([{ url: '/api/libraries/batch', method: 'PATCH', body: { mediaItemIds: ['1', '2'], year: 2001 } }]),
    );
  });

  it('sem permissão não há seleção nem arraste', () => {
    show(grid, { permissions: ['library.view'] });
    expect(screen.queryByRole('checkbox', { name: /Selecionar/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('media-1')).not.toHaveAttribute('draggable', 'true');
  });
});

describe('páginas', () => {
  it('biblioteca envia arquivos e pasta para si mesma', async () => {
    show(
      <Routes>
        <Route path="/libraries/:id" element={<LibraryPage />} />
      </Routes>,
      { path: '/libraries/b' },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar arquivos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pasta' }));
    expect(uploads.openFiles).toHaveBeenCalledWith('b');
    expect(uploads.openFolder).toHaveBeenCalledWith('b');
    expect(target('b')).not.toBeNull();
  });

  it('configurações salvam ocultação do sistema', async () => {
    show(<SettingsPage />);
    fireEvent.click(screen.getByRole('switch', { name: /Ocultar Não classificados/ }));
    await waitFor(() => expect(requests[0]?.body).toEqual({ hideEmptySystemLibrary: true }));
    expect(screen.getByRole('combobox', { name: 'Biblioteca padrão' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Arquivos duplicados' })).toBeInTheDocument();
  });
});
