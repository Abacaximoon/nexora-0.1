import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaGrid } from '@/features/media/MediaGrid';
import { mediaDetail } from '@/features/tmdb/fixtures';
import type { EngineItemMetadata, MediaDetail } from '@/lib/types';
import { MediaPage } from '@/pages/MediaPage';
import { card, renderApp } from '@/testing/app';
import { engineState } from './fixtures';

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
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });

function server(routes: Record<string, (url: string, body: unknown) => Response>) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    return routes[key]?.(url, body) ?? json([]);
  });
}
const sent = (fetch: ReturnType<typeof server>, method: string) =>
  fetch.mock.calls.filter(([, init]) => init?.method === method).map(([url, init]) => [url, init?.body as string | undefined]);

const EDITOR = ['library.view', 'media.edit_metadata'];
const empty: EngineItemMetadata = { state: null, history: [] };

const anime = (): MediaDetail =>
  mediaDetail({
    type: 'SERIES',
    year: 2001,
    series: {
      seasons: [
        {
          id: 's1',
          number: 1,
          title: null,
          overview: null,
          posterUrl: null,
          episodeCount: 1,
          episodes: [
            {
              id: 'e1',
              seasonNumber: 1,
              number: 1,
              absoluteNumber: null,
              title: 'Início',
              overview: null,
              airDate: null,
              runtimeMinutes: null,
              stillUrl: null,
              availability: 'AVAILABLE',
              progress: null,
            },
          ],
        },
      ],
    },
  });

const matched = engineState({
  status: 'MATCHED',
  primary: 'anilist',
  externalId: '10',
  confidence: 0.92,
  grouping: 'group',
  entries: [
    { externalId: '10', seasonNumber: 1, title: 'Obra no provedor', format: 'TV', episodesCount: 12, startDate: '2001-04-01', primary: true },
  ],
  related: [{ relation: 'SEQUEL', provider: 'anilist', externalId: '11', title: 'Continuação', format: 'TV', year: 2002, url: 'javascript:alert(1)' }],
});

function page(routes: Parameters<typeof server>[0], media: () => MediaDetail = anime, permissions = EDITOR) {
  const fetch = server({ 'GET /api/media/m': () => json(media()), ...routes });
  renderApp(
    <Routes>
      <Route path="/media/:id" element={<MediaPage />} />
    </Routes>,
    { fetch, permissions, path: '/media/m' },
  );
  return fetch;
}

async function open() {
  fireEvent.click(await screen.findByRole('button', { name: 'Corrigir identificação' }));
  const dialog = await screen.findByRole('dialog', { name: 'Corrigir identificação' });
  await within(dialog).findByRole('heading', { name: 'Situação' });
  return dialog;
}

describe('corrigir identificação', () => {
  it('abre pelo menu do card; sem a permissão o item não aparece', async () => {
    const fetch = server({ 'GET /api/media/m': () => json(anime()), 'GET /api/media/m/metadata': () => json(empty) });
    renderApp(<MediaGrid items={[card('m')]} />, { fetch, permissions: EDITOR });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Ações de Obra m' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Corrigir identificação' }));
    const dialog = await screen.findByRole('dialog', { name: 'Corrigir identificação' });
    expect(await within(dialog).findByText('Não identificada')).toBeInTheDocument();
  });

  it('não oferece a ação a quem não edita metadados', async () => {
    renderApp(<MediaGrid items={[card('m')]} />, { permissions: ['library.view', 'library.manage'] });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Ações de Obra m' }), { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: /Selecionar/ })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Corrigir identificação' })).not.toBeInTheDocument();
  });

  it('a página esconde o botão de quem só assiste', async () => {
    page({}, anime, ['library.view']);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Corrigir identificação' })).not.toBeInTheDocument();
  });

  it('confirma uma sugestão e acompanha de PENDING até MATCHED', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current: EngineItemMetadata = {
      state: engineState({
        status: 'AMBIGUOUS',
        candidates: [{ provider: 'anilist', externalId: '10', title: 'Obra Certa', year: 2001, imageUrl: null }],
      }),
      history: [],
    };
    const fetch = page({
      'GET /api/media/m/metadata': () => json(current),
      'POST /api/media/m/metadata/identify': () => {
        current = { state: engineState({ status: 'PENDING' }), history: [] };
        return json({ jobId: 'j', status: 'QUEUED' }, 202);
      },
    });
    const dialog = await open();
    expect(within(dialog).getByText('Ambígua — confirme')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Usar esta: Obra Certa (AniList)' }));
    expect(await within(dialog).findByText('Identificando…')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Pesquisar' })).toBeDisabled();
    expect(sent(fetch, 'POST')).toEqual([['/api/media/m/metadata/identify', '{"provider":"anilist","externalId":"10"}']]);
    current = { state: matched, history: [] };
    await vi.advanceTimersByTimeAsync(2_500);
    expect(await within(dialog).findByText('Identificada')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('confiança 92%');
    expect(dialog).toHaveTextContent('Temporada 1 ← Obra no provedor');
    // Endereço que não é http(s) não vira link.
    expect(within(dialog).queryByRole('link', { name: 'Continuação' })).not.toBeInTheDocument();
  });

  it('procura manualmente sem ano, mostra resultados por provedor e falhas, e usa um deles', async () => {
    const result = (provider: string, externalId: string, title: string) => ({
      provider,
      externalId,
      title,
      originalTitle: null,
      year: 2001,
      overview: 'Sinopse curta.',
      format: 'TV',
      imageUrl: null,
      url: null,
    });
    const fetch = page({
      'GET /api/media/m/metadata': () => json(empty),
      'GET /api/media/m/metadata/search': () =>
        json({ results: [result('anilist', '1', 'Um'), result('kitsu', '2', 'Dois')], failed: ['jikan'] }),
      'POST /api/media/m/metadata/identify': () => json({ jobId: 'j', status: 'QUEUED' }, 202),
    });
    const dialog = await open();
    expect(within(dialog).getByLabelText('Ano')).toHaveValue('2001');
    fireEvent.change(within(dialog).getByLabelText('Título'), { target: { value: 'Outra' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ignorar ano' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pesquisar' }));
    expect(await within(dialog).findByRole('list', { name: 'Resultados de AniList' })).toHaveTextContent('Um');
    expect(within(dialog).getByRole('list', { name: 'Resultados de Kitsu' })).toHaveTextContent('Dois');
    expect(dialog).toHaveTextContent('Não foi possível consultar: Jikan (MyAnimeList).');
    expect(fetch.mock.calls.map(([url]) => url)).toContain('/api/media/m/metadata/search?query=Outra&ignoreYear=true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Usar este resultado: Dois (Kitsu)' }));
    await waitFor(() =>
      expect(sent(fetch, 'POST')).toEqual([['/api/media/m/metadata/identify', '{"provider":"kitsu","externalId":"2"}']]),
    );
  });

  it('sem autorização orienta e bloqueia a busca', async () => {
    page({
      'GET /api/media/m/metadata': () => json(empty),
      'GET /api/media/m/metadata/search': () => json({ error: { code: 'METADATA_CONSENT_REQUIRED', message: 'x' } }, 409),
    });
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pesquisar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Administração → Metadados e provedores');
  });

  it('aplica o agrupamento e age sobre imagens e miniaturas', async () => {
    let current: EngineItemMetadata = { state: matched, history: [] };
    const fetch = page({
      'GET /api/media/m/metadata': () => json(current),
      'DELETE /api/media/m/metadata/images': () => json({ removed: 1 }),
      'POST /api/media/m/thumbnails/regenerate': () => json({ queued: 1 }),
      'POST /api/media/m/metadata/grouping': () => {
        current = { state: { ...matched, status: 'PENDING' }, history: [] };
        return json({ jobId: 'j', status: 'QUEUED' }, 202);
      },
    });
    const dialog = await open();
    fireEvent.click(within(dialog).getByText('Episódios (1)'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Regerar miniatura local de T1 E1' }));
    expect(await screen.findByText('1 miniatura na fila')).toBeInTheDocument();
    const still = within(dialog).getByRole('button', { name: 'Remover imagem do provedor de T1 E1' });
    await waitFor(() => expect(still).toBeEnabled());
    fireEvent.click(still);
    fireEvent.click(within(screen.getByRole('dialog', { name: /Remover a imagem/ })).getByRole('button', { name: 'Remover' }));
    expect(await screen.findByText('1 imagem removida')).toBeInTheDocument();
    expect(sent(fetch, 'DELETE')).toEqual([['/api/media/m/metadata/images', '{"kind":"still","episodeId":"e1"}']]);
    const apply = within(dialog).getByRole('button', { name: 'Aplicar' });
    await waitFor(() => expect(apply).toBeEnabled());
    fireEvent.click(apply);
    expect(await within(dialog).findByText('Identificando…')).toBeInTheDocument();
    expect(sent(fetch, 'POST')).toEqual([
      ['/api/media/m/thumbnails/regenerate', '{"episodeId":"e1"}'],
      ['/api/media/m/metadata/grouping', '{"grouping":"group"}'],
    ]);
  });

  it('restaura o histórico e desvincula só depois de confirmar', async () => {
    let current: EngineItemMetadata = {
      state: matched,
      history: [{ id: 'h1', action: 'link', provider: 'anilist', reason: 'Escolha manual', createdAt: '2026-12-01T10:00:00Z' }],
    };
    const fetch = page({
      'GET /api/media/m/metadata': () => json(current),
      'POST /api/media/m/metadata/restore': () => json({ state: matched }),
      'DELETE /api/media/m/metadata': () => {
        current = { state: engineState({ status: 'UNLINKED' }), history: current.history };
        return json(undefined, 204);
      },
    });
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole('button', { name: /^Restaurar:/ }));
    expect(sent(fetch, 'POST')).toEqual([]);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Restaurar este ponto?' })).getByRole('button', { name: 'Restaurar' }));
    expect(await screen.findByText('Histórico restaurado', { selector: '.text-sm.font-semibold' })).toBeInTheDocument();
    expect(sent(fetch, 'POST')).toEqual([['/api/media/m/metadata/restore', '{"historyId":"h1"}']]);
    const unlink = within(dialog).getByRole('button', { name: 'Desvincular' });
    await waitFor(() => expect(unlink).toBeEnabled());
    fireEvent.click(unlink);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Desvincular a obra?' })).getByRole('button', { name: 'Desvincular' }));
    expect(await within(dialog).findByText('Desvinculada')).toBeInTheDocument();
    expect(sent(fetch, 'DELETE')).toHaveLength(1);
  });
});
