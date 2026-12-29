import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TmdbMatchDialog, type TmdbMatchDialogProps } from './TmdbMatchDialog';
import type { TmdbSearchResult } from '@/lib/types';

/** Resultados sintéticos. */
const candidate = (tmdbId: number, title: string, year: number | null = 2001): TmdbSearchResult => ({
  tmdbId,
  mediaType: 'movie',
  title,
  originalTitle: null,
  year,
  overview: null,
  posterUrl: null,
});

function setup(extra: Partial<TmdbMatchDialogProps> = {}) {
  const props: TmdbMatchDialogProps = {
    open: true,
    onOpenChange: vi.fn(),
    kind: 'movie',
    initialTitle: 'Obra Sintética',
    initialYear: 2001,
    search: vi.fn(async () => [candidate(1, 'Obra Sintética'), candidate(2, 'Outra Obra', null)]),
    apply: vi.fn(async () => undefined),
    ...extra,
  };
  render(
    <TooltipProvider>
      <TmdbMatchDialog {...props} />
    </TooltipProvider>,
  );
  return props;
}

const button = (name: string) => screen.getByRole('button', { name });

describe('correspondência no TMDB', () => {
  it('parte do título e do ano atuais e só busca quando pedem', () => {
    const props = setup();
    expect(screen.getByLabelText('Título')).toHaveValue('Obra Sintética');
    expect(screen.getByLabelText('Ano')).toHaveValue('2001');
    expect(props.search).not.toHaveBeenCalled();
    expect(button('Usar este resultado')).toBeDisabled();
  });

  it('busca, deixa escolher um resultado, aplica e fecha', async () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '' } });
    fireEvent.click(button('Buscar'));
    expect(await screen.findByRole('status')).toHaveTextContent('2 resultados');
    expect(props.search).toHaveBeenCalledWith({ query: 'Obra Sintética', year: null });
    fireEvent.click(screen.getByRole('radio', { name: /Outra Obra/ }));
    fireEvent.click(button('Usar este resultado'));
    await waitFor(() => expect(props.onOpenChange).toHaveBeenCalledWith(false));
    expect(props.apply).toHaveBeenCalledWith(expect.objectContaining({ tmdbId: 2 }));
  });

  it('avisa quando não encontra nada', async () => {
    setup({ search: vi.fn(async () => []), kind: 'tv' });
    fireEvent.click(button('Buscar'));
    expect(await screen.findByRole('status')).toHaveTextContent('Nenhuma série encontrada');
  });

  it('mantém o diálogo aberto e mostra o erro quando a busca ou a atualização falham', async () => {
    const apply = vi.fn(async () => {
      throw new Error('Sem conexão com o TMDB.');
    });
    const props = setup({ apply });
    fireEvent.click(button('Buscar'));
    fireEvent.click(await screen.findByRole('radio', { name: /Obra Sintética/ }));
    fireEvent.click(button('Usar este resultado'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o TMDB.');
    expect(props.onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /Obra Sintética/ })).toBeChecked();
  });
});
