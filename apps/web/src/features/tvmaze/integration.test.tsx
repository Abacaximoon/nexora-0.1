import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mediaDetail, tmdbSettings } from '@/features/tmdb/fixtures';
import type { MediaDetail, TmdbItemState, TvmazeItemState } from '@/lib/types';
import MetadataPage from '@/pages/admin/MetadataPage';
import { MediaPage } from '@/pages/MediaPage';
import { renderApp } from '@/testing/app';
import { attribution, tvmazeSettings, tvmazeState } from './fixtures';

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

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function server(routes: Record<string, (url: string, body: unknown) => Response>) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    return routes[key]?.(url, body) ?? json({ candidates: [] });
  });
}
const sent = (fetch: ReturnType<typeof server>, method: string) =>
  fetch.mock.calls.filter(([, init]) => init?.method === method).map(([url, init]) => [url, init?.body as string | undefined]);

describe('painel de metadados', () => {
  const routes = (current: () => ReturnType<typeof tvmazeSettings>) => ({
    'GET /api/admin/tvmaze': () => json(current()),
    'GET /api/admin/tmdb': () => json(tmdbSettings()),
  });

  it('mostra o TVmaze primeiro, o TMDB como opcional, e autorizar liga a busca automática', async () => {
    let current = tvmazeSettings();
    const fetch = server({
      ...routes(() => current),
      'PATCH /api/admin/tvmaze': () => json((current = tvmazeSettings({ consent: true, ready: true, autoEnrich: true }))),
    });
    renderApp(<MetadataPage />, { fetch, permissions: ['settings.manage'] });
    const tvmaze = await screen.findByRole('region', { name: 'TVmaze' });
    const tmdb = await screen.findByRole('region', { name: 'TMDB' });
    expect(tvmaze.compareDocumentPosition(tmdb) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tmdb).toHaveTextContent('opcional');
    fireEvent.click(within(tvmaze).getByRole('checkbox', { name: 'Autorizo o envio de dados ao TVmaze' }));
    await waitFor(() => expect(sent(fetch, 'PATCH')).toEqual([['/api/admin/tvmaze', '{"consent":true,"autoEnrich":true}']]));
    await waitFor(() => expect(within(tvmaze).getByRole('switch', { name: /Buscar séries novas/ })).toBeChecked());
  });

  it('busca o acervo e confirma o desfecho no job, mesmo fora da primeira página', async () => {
    const counters = { total: 2, matched: 1, ambiguous: 1, notFound: 0, skipped: 0, failed: 0 };
    const fetch = server({
      ...routes(() => tvmazeSettings({ consent: true, ready: true })),
      'POST /api/admin/tvmaze/reprocess': () => json({ jobId: 'lote', status: 'QUEUED' }, 202),
      'GET /api/admin/jobs': (url) =>
        json(
          url.endsWith('page=2')
            ? { items: [{ id: 'lote', status: 'COMPLETED', result: counters }], totalPages: 2 }
            : { items: [], totalPages: 2 },
        ),
    });
    renderApp(<MetadataPage />, { fetch, permissions: ['settings.manage', 'admin.access'] });
    const tvmaze = await screen.findByRole('region', { name: 'TVmaze' });
    fireEvent.click(within(tvmaze).getByRole('button', { name: 'Buscar séries do acervo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar e buscar' }));
    expect(await screen.findByText(/^Busca concluída\. 2 obras · 1 vinculada · 1 ambígua\./)).toBeInTheDocument();
  });
});

const tmdbState = (extra: Partial<TmdbItemState> = {}): TmdbItemState => ({
  status: 'NONE',
  tmdbId: null,
  mediaType: null,
  manual: false,
  fetchedAt: null,
  error: null,
  ...extra,
});

const series = (tvmaze: Partial<TvmazeItemState> = {}, extra: Partial<MediaDetail> = {}) =>
  mediaDetail({ type: 'SERIES', posterUrl: null, series: { seasons: [] }, tmdb: tmdbState(), tvmaze: tvmazeState(tvmaze), ...extra });

const EDITOR = ['library.view', 'media.edit_metadata'];

function detail(media: MediaDetail, permissions = EDITOR, routes: Parameters<typeof server>[0] = {}) {
  const fetch = server({ 'GET /api/media/m': () => json(media), ...routes });
  renderApp(
    <Routes>
      <Route path="/media/:id" element={<MediaPage />} />
    </Routes>,
    { fetch, permissions, path: '/media/m' },
  );
  return fetch;
}
const region = (name: string) => screen.findByRole('region', { name });

describe('série no detalhe', () => {
  it('sem capa e sem autorização, leva quem administra à ativação e bloqueia a busca', async () => {
    detail(series({ ready: false }), [...EDITOR, 'settings.manage']);
    const guide = await region('Série sem capa');
    expect(within(guide).getByRole('link', { name: 'Ativar busca no TVmaze' })).toHaveAttribute('href', '/admin/metadata');
    const panel = await region('Dados do TVmaze');
    expect(within(panel).getByRole('button', { name: 'Procurar no TVmaze' })).toBeDisabled();
  });

  it('busca pela capa, sem ano quando apagado, e vincula o resultado escolhido', async () => {
    const result = { tvmazeId: 5, title: 'Obra Sintética', year: 2004, overview: null, posterUrl: null, network: 'Canal', language: 'English', url: 'https://www.tvmaze.com/shows/5/x' };
    const fetch = detail(series({ ready: true }), EDITOR, {
      'GET /api/media/m/tvmaze/search': () => json({ results: [result] }),
      'PUT /api/media/m/tvmaze': () => json({ jobId: 'j', status: 'QUEUED' }, 202),
    });
    fireEvent.click(within(await region('Série sem capa')).getByRole('button', { name: 'Buscar capa' }));
    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    fireEvent.click(await screen.findByRole('radio', { name: /2004.*Canal/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Usar este resultado' }));
    await waitFor(() => expect(sent(fetch, 'PUT')).toEqual([['/api/media/m/tvmaze', '{"tvmazeId":5}']]));
    expect(fetch.mock.calls.map(([url]) => url)).toContain('/api/media/m/tvmaze/search?query=Obra+Sint%C3%A9tica&ignoreYear=true');
    expect(await screen.findByText('Buscando dados no TVmaze…')).toBeInTheDocument();
  });

  it('não mistura fornecedores: vinculada ao TMDB, o TVmaze explica e não busca', async () => {
    detail(series({ ready: true }, { tmdb: tmdbState({ status: 'MATCHED', tmdbId: 1, mediaType: 'tv', ready: true }) }));
    const panel = await region('Dados do TVmaze');
    const button = within(panel).getByRole('button', { name: 'Procurar no TVmaze' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/usa dados do TMDB.*[Dd]esvincule/);
    expect(screen.queryByRole('region', { name: 'Série sem capa' })).not.toBeInTheDocument();
  });

  it('vinculada ao TVmaze: o TMDB não busca, a atribuição aparece a todos e a nota não inventa votos', async () => {
    detail(
      series({ status: 'MATCHED', tvmazeId: 5, ready: true }, {
        tmdb: tmdbState({ ready: true }),
        posterUrl: '/api/artwork/p',
        rating: { average: 8.1, votes: null, source: 'tvmaze' },
        attribution,
      }),
    );
    const tmdb = await region('Dados do TMDB');
    expect(within(tmdb).getByRole('button', { name: 'Procurar no TMDB' })).toBeDisabled();
    expect(screen.getByText(/TVmaze 8,1\/10/)).not.toHaveTextContent('voto');
    expect(screen.getByRole('link', { name: /^TVmaze/ })).toHaveAttribute('href', attribution.url);
    expect(screen.getByRole('link', { name: /CC BY-SA 4\.0/ })).toHaveAttribute('href', attribution.licenseUrl);
  });

  it('quem só assiste vê a atribuição, sem ações', async () => {
    const fetch = detail(series({ status: 'MATCHED', tvmazeId: 5 }, { attribution }), ['library.view']);
    expect(await screen.findByText(/Dados e imagens:/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /TVmaze|capa/ })).not.toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => url.includes('loose-episodes'))).toBe(false);
  });

  it('junta episódios soltos só depois de revisar e confirmar', async () => {
    const fetch = detail(series(), EDITOR, {
      'GET /api/media/m/loose-episodes': () =>
        json({
          candidates: [
            { itemId: 'a', title: 'Solto A', fileName: 'a.mkv', season: 1, episode: 2, absolute: false, exists: true },
            { itemId: 'b', title: 'Solto B', fileName: 'b.mkv', season: 1, episode: 30, absolute: true, exists: false },
          ],
        }),
      'POST /api/media/m/loose-episodes': () => json({ grouped: 1 }),
    });
    const loose = await region('Episódios soltos');
    expect(loose).toHaveTextContent('2 episódios soltos encontrados');
    fireEvent.click(within(loose).getByRole('checkbox', { name: /b\.mkv/ }));
    fireEvent.change(within(loose).getByLabelText('Temporada de b.mkv'), { target: { value: '2' } });
    fireEvent.change(within(loose).getByLabelText('Episódio de b.mkv'), { target: { value: '4' } });
    fireEvent.click(within(loose).getByRole('button', { name: 'Juntar à série' }));
    expect(sent(fetch, 'POST')).toEqual([]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Juntar' }));
    await waitFor(() =>
      expect(sent(fetch, 'POST')).toEqual([['/api/media/m/loose-episodes', '{"items":[{"itemId":"b","season":2,"episode":4}]}']]),
    );
  });
});
