import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TmdbPanel as TmdbPage } from './TmdbPanel';
import { MediaPage } from '@/pages/MediaPage';
import { renderApp } from '@/testing/app';
import { CastList } from './CastList';
import { mediaDetail, tmdbSettings } from './fixtures';
import { tmdbKey } from './queries';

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
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

const SECRET = 'credencial-sintetica-de-teste';
const json = (body: unknown, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status });

/** Servidor sintético: `routes` responde por "MÉTODO caminho". */
function server(routes: Record<string, (url: string, body: unknown) => Response>) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    return routes[key]?.(url, body) ?? json([]);
  });
}
const calls = (fetch: ReturnType<typeof server>, method: string) =>
  fetch.mock.calls.filter(([, init]) => init?.method === method).map(([url, init]) => [url, init?.body as string | undefined]);

describe('página de administração do TMDB', () => {
  it('salva a credencial sem deixá-la em cache, armazenamento ou endereço', async () => {
    const fetch = server({
      'GET /api/admin/tmdb': () => json(tmdbSettings()),
      'PUT /api/admin/tmdb/credential': () => json(tmdbSettings({ configured: true, source: 'panel', credentialType: 'token' })),
    });
    const { client } = renderApp(<TmdbPage />, { fetch });
    const field = await screen.findByLabelText('Token de leitura ou chave da API');
    fireEvent.change(field, { target: { value: SECRET } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar credencial' }));
    await screen.findByRole('button', { name: 'Remover credencial' });
    expect(calls(fetch, 'PUT')).toEqual([['/api/admin/tmdb/credential', JSON.stringify({ credential: SECRET })]]);
    const cached = JSON.stringify([
      client.getQueryCache().getAll().map((query) => [query.queryKey, query.state.data]),
      client.getMutationCache().getAll().map((mutation) => mutation.state.variables),
      window.localStorage,
      window.sessionStorage,
      window.location.href,
    ]);
    expect(cached).not.toContain(SECRET);
    expect(fetch.mock.calls.every(([url]) => !url.includes(SECRET))).toBe(true);
  });

  it('mostra a recusa do servidor e o resultado do teste', async () => {
    const fetch = server({
      'GET /api/admin/tmdb': () => json(tmdbSettings({ configured: true, source: 'panel', consent: true, ready: true })),
      'PUT /api/admin/tmdb/credential': () => json({ error: { code: 'TMDB_CREDENTIAL_INVALID', message: 'Formato de credencial inválido.' } }, 400),
      'POST /api/admin/tmdb/test': () => json({ ok: true, message: 'Conexão confirmada.' }),
    });
    renderApp(<TmdbPage />, { fetch });
    fireEvent.change(await screen.findByLabelText('Token de leitura ou chave da API'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar credencial' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Formato de credencial inválido.');
    fireEvent.click(screen.getByRole('button', { name: 'Testar conexão' }));
    expect(await screen.findByText('Conexão confirmada.')).toBeInTheDocument();
  });

  it('registra o consentimento e inicia o lote', async () => {
    let current = tmdbSettings({ configured: true, source: 'panel' });
    const fetch = server({
      'GET /api/admin/tmdb': () => json(current),
      'PATCH /api/admin/tmdb': () => json((current = { ...current, consent: true, ready: true })),
      'POST /api/admin/tmdb/reprocess': () => {
        current = { ...current, activeJob: { jobId: 'j', status: 'QUEUED', progress: 0 } };
        return json({ jobId: 'j', status: 'QUEUED' }, 202);
      },
    });
    renderApp(<TmdbPage />, { fetch });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Autorizo o envio de dados ao TMDB' }));
    const start = screen.getByRole('button', { name: 'Buscar dados do acervo' });
    await waitFor(() => expect(start).toBeEnabled());
    expect(calls(fetch, 'PATCH')).toEqual([['/api/admin/tmdb', '{"consent":true}']]);
    fireEvent.click(start);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar e buscar' }));
    expect(await screen.findByRole('progressbar', { name: 'Busca no TMDB' })).toBeInTheDocument();
    expect(calls(fetch, 'POST')).toEqual([['/api/admin/tmdb/reprocess', '{"refresh":false}']]);
  });
});

const detail = (fetch: ReturnType<typeof server>, permissions: string[]) =>
  renderApp(
    <Routes>
      <Route path="/media/:id" element={<MediaPage />} />
    </Routes>,
    { fetch, permissions, path: '/media/m' },
  );

const matched = { status: 'MATCHED', tmdbId: 7, mediaType: 'movie', manual: false, fetchedAt: null, error: null } as const;

describe('detalhe com dados do TMDB', () => {
  it('mostra avaliação e elenco; quem não edita não vê ações do TMDB', async () => {
    const fetch = server({
      'GET /api/media/m': () =>
        json(
          mediaDetail({
            tmdb: matched,
            rating: { average: 8.4, votes: 1200 },
            cast: [
              { id: 'd', name: 'Pessoa Diretora', character: null, role: 'DIRECTOR', profileUrl: null },
              { id: 'a', name: 'Pessoa Atriz', character: 'Personagem', role: 'ACTOR', profileUrl: '/api/artwork/a' },
            ],
          }),
        ),
    });
    detail(fetch, ['library.view']);
    expect(await screen.findByText(/TMDB 8,4\/10 \(1\.200 votos\)/)).toBeInTheDocument();
    const cast = screen.getByRole('region', { name: 'Elenco e equipe' });
    expect(within(cast).getByText('Personagem')).toBeInTheDocument();
    expect(within(cast).getByText('Direção')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /TMDB/ })).not.toBeInTheDocument();
  });

  it('sem campos do TMDB, a tela continua como antes', async () => {
    detail(server({ 'GET /api/media/m': () => json(mediaDetail()) }), ['library.view']);
    expect(await screen.findByRole('heading', { level: 1, name: 'Obra Sintética' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Elenco e equipe' })).not.toBeInTheDocument();
    expect(screen.queryByText(/TMDB/)).not.toBeInTheDocument();
  });

  it('corrige a correspondência: busca por título e ano, aplica e acompanha o processamento', async () => {
    const fetch = server({
      'GET /api/media/m': () => json(mediaDetail({ tmdb: { ...matched, status: 'NOT_FOUND', tmdbId: null } })),
      'GET /api/media/m/tmdb/search': () =>
        json({ results: [{ tmdbId: 9, mediaType: 'movie', title: 'Obra Certa', originalTitle: null, year: 2001, overview: null, posterUrl: null }] }),
      'PUT /api/media/m/tmdb': () => json({ jobId: 'j', status: 'QUEUED' }, 202),
    });
    detail(fetch, ['library.view', 'media.edit_metadata']);
    fireEvent.click(await screen.findByRole('button', { name: 'Procurar no TMDB' }));
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Obra Certa/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Usar este resultado' }));
    expect(await screen.findByText('Buscando dados no TMDB…')).toBeInTheDocument();
    expect(fetch.mock.calls.map(([url]) => url)).toContain('/api/media/m/tmdb/search?query=Obra+Sint%C3%A9tica&year=2001');
    expect(calls(fetch, 'PUT')).toEqual([['/api/media/m/tmdb', '{"tmdbId":9,"mediaType":"movie"}']]);
  });

  it('vinculada: atualiza os dados e só desvincula depois de confirmar', async () => {
    const fetch = server({
      'GET /api/media/m': () => json(mediaDetail({ tmdb: matched })),
      'POST /api/media/m/tmdb/refresh': () => json({ jobId: 'j', status: 'QUEUED' }, 202),
      'DELETE /api/media/m/tmdb': () => new Response(null, { status: 204 }),
    });
    detail(fetch, ['library.view', 'media.edit_metadata']);
    fireEvent.click(await screen.findByRole('button', { name: 'Desvincular' }));
    expect(calls(fetch, 'DELETE')).toEqual([]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Desvincular' }));
    await waitFor(() => expect(calls(fetch, 'DELETE')).toHaveLength(1));
    fireEvent.click(await screen.findByRole('button', { name: 'Atualizar dados' }));
    await waitFor(() => expect(calls(fetch, 'POST')).toHaveLength(1));
  });

  it('mostra a falha informada pelo servidor', async () => {
    detail(
      server({ 'GET /api/media/m': () => json(mediaDetail({ tmdb: { ...matched, error: 'O TMDB está indisponível.' } })) }),
      ['library.view', 'media.edit_metadata'],
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('O TMDB está indisponível.');
  });
});

describe('fim do lote do TMDB', () => {
  const ready = tmdbSettings({ configured: true, source: 'panel', consent: true, ready: true });
  const running = { ...ready, activeJob: { jobId: 'lote', status: 'RUNNING' as const, progress: 40 } };
  const counters = { total: 3, matched: 3, ambiguous: 0, notFound: 0, skipped: 0, failed: 0 };
  const job = (extra: object) => ({ id: 'lote', type: 'METADATA', targetId: 'bulk', status: 'COMPLETED', error: null, result: counters, ...extra });
  const ADMIN = ['settings.manage', 'admin.access'];

  async function finish(jobs: () => Response, permissions = ADMIN) {
    let current = running;
    const fetch = server({ 'GET /api/admin/tmdb': () => json(current), 'GET /api/admin/jobs': jobs });
    const { client } = renderApp(<TmdbPage />, { fetch, permissions });
    await screen.findByRole('progressbar', { name: 'Busca no TMDB' });
    current = ready as typeof running;
    await client.invalidateQueries({ queryKey: tmdbKey });
    return fetch;
  }
  const found = (extra: object) => () => json({ items: [job(extra)] });

  it('só afirma sucesso com o job concluído sem falhas', async () => {
    const fetch = await finish(found({}));
    expect(await screen.findByText(/^Busca concluída\. 3 obras · 3 vinculadas/)).toBeInTheDocument();
    expect(fetch.mock.calls.map(([url]) => url)).toContain('/api/admin/jobs?type=METADATA&limit=100');
  });

  it('relata o lote que falhou', async () => {
    await finish(found({ status: 'FAILED', result: null, error: 'O TMDB recusou a credencial.' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A busca falhou. O TMDB recusou a credencial.');
    expect(screen.queryByText(/concluída/)).not.toBeInTheDocument();
  });

  it('relata a conclusão parcial', async () => {
    await finish(found({ result: { ...counters, matched: 2, failed: 1 } }));
    expect(await screen.findByText(/^Busca concluída parcialmente: 3 obras · 2 vinculadas · 1 com falha/)).toBeInTheDocument();
  });

  it('é falha quando nenhuma obra pôde ser consultada', async () => {
    await finish(found({ result: { ...counters, matched: 0, failed: 3 } }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A busca falhou em todas as obras');
  });

  it('avisa o cancelamento', async () => {
    await finish(found({ status: 'CANCELLED', result: null }));
    expect(await screen.findByText(/A busca foi cancelada/)).toBeInTheDocument();
  });

  it.each([
    ['o job não está na lista', () => json({ items: [] })],
    ['a consulta falha', () => json({ error: { code: 'X', message: 'erro' } }, 500)],
    ['o job ainda não terminou', found({ status: 'QUEUED', result: null })],
    ['não há resultado', found({ result: null })],
  ])('usa texto neutro quando %s', async (_name, jobs) => {
    await finish(jobs);
    expect(await screen.findByText(/Confira o resultado em Processamento/)).toBeInTheDocument();
    expect(screen.queryByText(/concluída/)).not.toBeInTheDocument();
  });

  it('sem admin.access, não consulta os jobs e orienta sem afirmar sucesso', async () => {
    const fetch = await finish(found({}), ['settings.manage']);
    expect(await screen.findByText(/quem administra o servidor.*Processamento/)).toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => url.startsWith('/api/admin/jobs'))).toBe(false);
  });

  it('confirma também o lote que termina antes do primeiro acompanhamento', async () => {
    const fetch = server({
      'GET /api/admin/tmdb': () => json(ready),
      'POST /api/admin/tmdb/reprocess': () => json({ jobId: 'lote', status: 'QUEUED' }, 202),
      'GET /api/admin/jobs': found({ status: 'FAILED', result: null, error: 'Falhou cedo.' }),
    });
    renderApp(<TmdbPage />, { fetch, permissions: ADMIN });
    fireEvent.click(await screen.findByRole('button', { name: 'Buscar dados do acervo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar e buscar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Falhou cedo.');
  });
});

describe('foto do elenco', () => {
  it('mostra as iniciais quando a imagem falha e tenta de novo se o endereço mudar', () => {
    const person = { id: 'a', name: 'Pessoa Atriz', character: null, role: 'ACTOR' as const, profileUrl: '/api/artwork/a' };
    const { container, rerender } = render(<CastList cast={[person]} />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('PA')).toBeInTheDocument();
    rerender(<CastList cast={[{ ...person, profileUrl: '/api/artwork/b' }]} />);
    expect(container.querySelector('img')).toHaveAttribute('src', '/api/artwork/b');
  });
});
