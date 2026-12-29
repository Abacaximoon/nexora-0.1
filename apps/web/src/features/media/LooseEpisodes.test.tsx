import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LooseEpisode } from '@/lib/types';
import { renderApp } from '@/testing/app';
import { LooseEpisodes } from './LooseEpisodes';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const candidate = (itemId: string, episode: number, extra: Partial<LooseEpisode> = {}): LooseEpisode => ({
  itemId,
  title: `Solto ${itemId}`,
  fileName: `${itemId}.mkv`,
  season: 1,
  episode,
  absolute: false,
  exists: false,
  ...extra,
});

async function setup(candidates: LooseEpisode[], known: string[] = []) {
  const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
    new Response(JSON.stringify(init?.method === 'POST' ? { grouped: 1 } : { candidates })),
  );
  renderApp(<LooseEpisodes mediaId="m" known={new Set(known)} />, { fetch });
  await screen.findByRole('region', { name: 'Episódios soltos' });
  return () => fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => init!.body as string);
}
const box = (name: string) => screen.getByRole('checkbox', { name });
const join = () => screen.getByRole('button', { name: 'Juntar à série' });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('episódios soltos', () => {
  it('começa sem nada marcado e só junta o que foi escolhido', async () => {
    const posted = await setup([candidate('a', 2), candidate('b', 3)]);
    expect(box('a.mkv')).not.toBeChecked();
    expect(box('b.mkv')).not.toBeChecked();
    expect(join()).toBeDisabled();
    expect(join()).toHaveAccessibleDescription('Marque os arquivos que quer juntar.');
    fireEvent.click(box('b.mkv'));
    fireEvent.click(join());
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Juntar' }));
    await waitFor(() => expect(posted()).toEqual(['{"items":[{"itemId":"b","season":1,"episode":3}]}']));
  });

  it('editar um campo não marca o arquivo', async () => {
    await setup([candidate('a', 2)]);
    type('Episódio de a.mkv', '5');
    expect(box('a.mkv')).not.toBeChecked();
    expect(join()).toBeDisabled();
  });

  it('avisa quando a numeração é alterada, inclusive para um episódio que já existe', async () => {
    await setup([candidate('a', 2)], ['2:4']);
    expect(screen.queryByText(/Numeração alterada/)).not.toBeInTheDocument();
    type('Temporada de a.mkv', '2');
    type('Episódio de a.mkv', '4');
    expect(screen.getByText(/Numeração alterada: de T1 E2 para T2 E4/)).toBeInTheDocument();
    expect(screen.getByText(/T2 E4 já existe: entra como outra versão/)).toBeInTheDocument();
  });

  it('avisa a outra versão vinda do servidor e dois arquivos marcados no mesmo episódio', async () => {
    await setup([candidate('a', 1, { exists: true }), candidate('b', 2), candidate('c', 2)]);
    expect(screen.getByText(/T1 E1 já existe: entra como outra versão/)).toBeInTheDocument();
    expect(screen.queryByText(/mesmo episódio/)).not.toBeInTheDocument();
    fireEvent.click(box('b.mkv'));
    fireEvent.click(box('c.mkv'));
    expect(screen.getAllByText(/Outro arquivo marcado também é T1 E2: viram versões do mesmo episódio/)).toHaveLength(2);
  });

  it('a confirmação lista cada destino e diz que não há desfazer; cancelar não envia', async () => {
    const posted = await setup([candidate('a', 1, { exists: true }), candidate('b', 2)]);
    fireEvent.click(box('a.mkv'));
    fireEvent.click(box('b.mkv'));
    fireEvent.click(join());
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('a.mkv → T1 E1 (outra versão)');
    expect(dialog).toHaveTextContent('b.mkv → T1 E2');
    expect(dialog).toHaveTextContent('Não há como desfazer automaticamente');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(posted()).toEqual([]);
  });
});
