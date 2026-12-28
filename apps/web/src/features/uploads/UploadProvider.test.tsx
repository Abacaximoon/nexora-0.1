import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { sessionKey } from '@/features/auth/session';
import { librariesKey } from '@/features/libraries/queries';
import { useUploads } from './context';
import { UploadProvider } from './UploadProvider';

const tus = vi.hoisted(() => ({ sent: [] as { name: string; metadata: Record<string, string> }[] }));
vi.mock('tus-js-client', () => ({
  DetailedError: class extends Error {},
  Upload: class {
    url = null;
    constructor(
      private file: File,
      private options: { metadata: Record<string, string> },
    ) {}
    start() {
      tus.sent.push({ name: this.file.name, metadata: this.options.metadata });
    }
    abort() {
      return Promise.resolve();
    }
  },
}));

const video = (name: string) => new File(['abc'], name, { lastModified: 1 });

function Harness() {
  const { openFiles, openManual, openCenter } = useUploads();
  return (
    <>
      <button onClick={() => openFiles()}>arquivos</button>
      <button onClick={() => openFiles('sem-acesso')}>bloqueado</button>
      <button onClick={() => openManual()}>manual</button>
      <button onClick={openCenter}>central</button>
      <a href="#x" data-upload-library-id="card">
        <span>Cartão sintético</span>
      </a>
      <div data-upload-library-id="sem-acesso">Outro cartão</div>
    </>
  );
}

function setup(path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(sessionKey, {
    id: 'u',
    permissions: ['media.upload', 'library.view'],
    preferences: { defaultLibraryId: 'pref' },
  });
  client.setQueryData(librariesKey, [
    { id: 'card', name: 'Cartão', autoOrganize: true },
    { id: 'pref', name: 'Preferida', autoOrganize: true },
  ]);
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TooltipProvider>
          <MemoryRouter initialEntries={[path]}>
            <UploadProvider>
              <Harness />
            </UploadProvider>
          </MemoryRouter>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function drag(type: string, target: Element, files: File[]) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: ['Files'], files, items: files.map(() => ({ kind: 'file', getAsFile: () => null })), dropEffect: '' },
  });
  // Sem `webkitGetAsEntry` e sem `getAsFile`, o código usa `files`.
  if (type === 'drop') Object.defineProperty((event as DragEvent).dataTransfer, 'items', { value: [] });
  act(() => void target.dispatchEvent(event));
}

const pick = (files: File[]) => {
  const input = document.querySelector<HTMLInputElement>('input[data-upload-picker="files"]')!;
  fireEvent.change(input, { target: { files } });
};

beforeEach(() => {
  tus.sent.length = 0;
  window.localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [], totalPages: 1 }), { status: 200 })));
});
afterEach(() => vi.unstubAllGlobals());

describe('UploadProvider', () => {
  it('o botão abre só o seletor e envia em auto para a preferida, avisando os recusados', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    setup();
    fireEvent.click(screen.getByText('arquivos'));
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    pick([video('a.mkv'), new File(['x'], 'notas.txt')]);
    await waitFor(() => expect(tus.sent).toHaveLength(1));
    expect(tus.sent[0]!.metadata).toMatchObject({ libraryId: 'pref', mode: 'auto' });
    expect(screen.getByText(/notas\.txt/)).toBeInTheDocument();
    const panel = screen.getByRole('dialog', { name: 'Transferências' });
    expect(panel).toHaveAttribute('aria-modal', 'false');
    click.mockRestore();
  });

  it('usa a biblioteca da rota e não abre o seletor para destino sem acesso', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    setup('/libraries/card');
    fireEvent.click(screen.getByText('bloqueado'));
    expect(click).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('arquivos'));
    pick([video('a.mkv')]);
    await waitFor(() => expect(tus.sent[0]?.metadata.libraryId).toBe('card'));
    click.mockRestore();
  });

  it('destaca o cartão sob o arraste, envia para ele e limpa o destaque', async () => {
    setup();
    const card = screen.getByText('Cartão sintético');
    const link = card.closest('a')!;
    drag('dragenter', card, [video('a.mkv'), video('b.mkv')]);
    drag('dragover', card, [video('a.mkv'), video('b.mkv')]);
    expect(link).toHaveAttribute('data-upload-drag', 'over');
    expect(screen.getByText('Outro cartão')).toHaveAttribute('data-upload-drag', 'target');
    expect(screen.getByText('Solte para adicionar à biblioteca Cartão')).toBeInTheDocument();
    expect(screen.getByText('2 itens')).toBeInTheDocument();
    drag('drop', card, [video('a.mkv')]);
    await waitFor(() => expect(tus.sent[0]?.metadata.libraryId).toBe('card'));
    expect(link).not.toHaveAttribute('data-upload-drag');
  });

  it('não desvia um cartão sem acesso e ignora arraste interno', async () => {
    setup();
    drag('drop', screen.getByText('Outro cartão'), [video('a.mkv')]);
    await screen.findByText('Sem acesso à biblioteca de destino');
    const card = screen.getByText('Cartão sintético');
    fireEvent.dragStart(card);
    drag('dragenter', card, [video('a.mkv')]);
    drag('drop', card, [video('a.mkv')]);
    await act(async () => {});
    expect(tus.sent).toEqual([]);
  });

  it('mantém o envio manual para a Caixa de entrada', () => {
    setup();
    fireEvent.click(screen.getByText('manual'));
    expect(screen.getByRole('dialog', { name: 'Envio manual' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Enviar para a Caixa de entrada/ })).toBeChecked();
  });

  it('minimiza, expande e confirma antes de cancelar todos', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    setup();
    fireEvent.click(screen.getByText('arquivos'));
    pick([video('a.mkv')]);
    await waitFor(() => expect(tus.sent).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Minimizar transferências' }));
    expect(screen.queryByRole('listitem')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expandir transferências' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar todos' }));
    expect(screen.getByRole('dialog', { name: 'Cancelar todos os envios?' })).toBeInTheDocument();
    click.mockRestore();
  });
});