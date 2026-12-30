import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tmdbSettings } from '@/features/tmdb/fixtures';
import { tvmazeSettings } from '@/features/tvmaze/fixtures';
import type { EngineDashboard, EngineSettingsUpdate } from '@/lib/types';
import MetadataPage from '@/pages/admin/MetadataPage';
import { renderApp } from '@/testing/app';
import { EngineSettingsPanel } from './EngineSettingsPanel';
import { dashboard } from './fixtures';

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

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function server(routes: Record<string, (url: string, body: unknown) => Response>) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    return routes[key]?.(url, body) ?? json([]);
  });
}
const sent = (fetch: ReturnType<typeof server>, method: string) =>
  fetch.mock.calls.filter(([, init]) => init?.method === method).map(([url, init]) => [url, init?.body as string | undefined]);

/** Servidor que aplica o PATCH sobre o painel atual. */
function live(initial: EngineDashboard, routes: Parameters<typeof server>[0] = {}) {
  let current = initial;
  const fetch = server({
    'GET /api/admin/metadata': () => json(current),
    'PATCH /api/admin/metadata': (_url, body) => {
      const update = body as EngineSettingsUpdate;
      // Como o backend: a ordem chega parcial e é mesclada.
      const priority = { ...current.settings.priority, ...update.priority };
      current = { ...current, settings: { ...current.settings, ...update, priority } as EngineDashboard['settings'] };
      return json(current);
    },
    ...routes,
  });
  return { fetch, set: (next: EngineDashboard) => (current = next) };
}

const show = (fetch: ReturnType<typeof server>, permissions = ['settings.manage', 'admin.access']) =>
  renderApp(<EngineSettingsPanel />, { fetch, permissions });

describe('motor de metadados na administração', () => {
  it('fica antes do TVmaze e do TMDB, sob o título novo', async () => {
    const { fetch } = live(dashboard(), {
      'GET /api/admin/tvmaze': () => json(tvmazeSettings()),
      'GET /api/admin/tmdb': () => json(tmdbSettings()),
    });
    renderApp(<MetadataPage />, { fetch, permissions: ['settings.manage'] });
    expect(screen.getByRole('heading', { level: 1, name: 'Metadados e provedores' })).toBeInTheDocument();
    const engine = await screen.findByRole('heading', { name: /Identificação automática:/ });
    const tvmaze = await screen.findByRole('region', { name: 'TVmaze' });
    expect(engine.compareDocumentPosition(tvmaze) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('sem autorização não compartilha nada, explica os controles bloqueados e permite autorizar', async () => {
    const { fetch } = live(dashboard());
    show(fetch);
    expect(await screen.findByRole('heading', { name: /Sem compartilhamento/ })).toBeInTheDocument();
    expect(screen.getByText(/Nunca são enviados arquivos de vídeo/)).toBeInTheDocument();
    for (const name of [/^Buscar pôsteres/, /^Buscar banners/, /^Buscar imagens de episódios/, /^Atualizar metadados/]) {
      const control = screen.getByRole('switch', { name });
      expect(control).toBeDisabled();
      expect(control).toHaveAccessibleName(/Ativado após autorização/);
    }
    expect(screen.getByRole('switch', { name: /^Gerar miniaturas locais/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Testar conexão' })).toHaveAccessibleDescription('Ativado após autorização.');
    expect(screen.getByRole('button', { name: 'Identificar acervo novamente' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Permitir identificação automática' }));
    expect(await screen.findByRole('heading', { name: /Permitida/ })).toBeInTheDocument();
    expect(sent(fetch, 'PATCH')).toEqual([['/api/admin/metadata', '{"consent":true,"autoIdentify":true}']]);
    expect(screen.getByRole('switch', { name: /^Buscar pôsteres/ })).toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Idioma principal' })).toHaveTextContent('Português do Brasil');
    expect(screen.getByRole('combobox', { name: 'Idioma alternativo' })).toHaveTextContent('English');
    expect(screen.getByRole('combobox', { name: 'Processamentos simultâneos' })).toHaveTextContent('Automático e limitado');
    expect(screen.getByRole('combobox', { name: 'Agrupar temporadas de animes' })).toHaveTextContent('Agrupar em uma série');
  });

  it('salva só o campo alterado, a ordem dos provedores e confirma a revogação', async () => {
    const { fetch } = live(dashboard({}, { consent: true, autoIdentify: true }));
    show(fetch);
    fireEvent.click(await screen.findByRole('switch', { name: /^Buscar banners/ }));
    expect(await screen.findByText('Buscar banners: desligado.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mover Jikan (MyAnimeList) para cima' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Mover Jikan (MyAnimeList) para cima' }));
    await screen.findByText(/^Ordem atualizada: Jikan/);
    fireEvent.click(screen.getByRole('button', { name: 'Revogar autorização' }));
    expect(sent(fetch, 'PATCH')).toHaveLength(2);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revogar' }));
    await screen.findByRole('heading', { name: /Sem compartilhamento/ });
    expect(sent(fetch, 'PATCH').map(([, body]) => body)).toEqual([
      '{"fetchBanners":false}',
      '{"priority":{"anime":["jikan","anilist","kitsu"]}}',
      '{"consent":false}',
    ]);
  });

  it('mostra o erro do servidor ao salvar', async () => {
    const { fetch } = live(dashboard(), {
      'PATCH /api/admin/metadata': () => json({ error: { code: 'X', message: 'Não deu para salvar.' } }, 500),
    });
    show(fetch);
    fireEvent.click(await screen.findByRole('switch', { name: /^Cache persistente/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para salvar.');
  });

  it('testa a conexão por provedor e trata o excesso de pedidos', async () => {
    let limited = false;
    const { fetch } = live(dashboard({}, { consent: true }), {
      'POST /api/admin/metadata/test': () =>
        limited
          ? json({ error: { code: 'RATE_LIMITED', message: 'x' } }, 429)
          : json({ ok: false, message: 'Um provedor não respondeu.', providers: { anilist: true, kitsu: false } }),
    });
    show(fetch);
    const test = await screen.findByRole('button', { name: 'Testar conexão' });
    fireEvent.click(test);
    const list = await screen.findByRole('list', { name: 'Resultado do teste' });
    expect(list).toHaveTextContent('AniList: disponível');
    expect(list).toHaveTextContent('Kitsu: indisponível');
    limited = true;
    await waitFor(() => expect(test).toBeEnabled());
    fireEvent.click(test);
    expect(await screen.findByRole('alert')).toHaveTextContent('Muitas solicitações');
  });

  it('confirma o reprocessamento, acompanha o progresso e resume o resultado', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ready = dashboard({}, { consent: true });
    const backend = live(ready, {
      'POST /api/admin/metadata/reprocess': () => {
        backend.set({ ...ready, activeJob: { id: 'j', status: 'RUNNING', progress: 40, result: null } });
        return json({ jobId: 'j', status: 'QUEUED' }, 202);
      },
      'GET /api/admin/jobs': () =>
        json({
          items: [{ id: 'j', status: 'COMPLETED', result: { total: 5, matched: 2, ambiguous: 1, notFound: 1, skipped: 1, failed: 0 } }],
          totalPages: 1,
        }),
    });
    show(backend.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Identificar acervo novamente' }));
    expect(sent(backend.fetch, 'POST')).toEqual([]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Identificar' }));
    expect(await screen.findByRole('progressbar', { name: 'Progresso das pesquisas' })).toBeInTheDocument();
    expect(sent(backend.fetch, 'POST')).toEqual([['/api/admin/metadata/reprocess', '{"refresh":false}']]);
    backend.set(ready);
    await vi.advanceTimersByTimeAsync(3_500);
    expect(
      (await screen.findAllByText(/2 identificadas, 1 ambígua, 1 sem correspondência, 1 ignorada, 0 falhas/)).length,
    ).toBeGreaterThan(0);
    const reads = () => backend.fetch.mock.calls.filter(([url, init]) => url === '/api/admin/metadata' && !init?.method).length;
    const before = reads();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reads()).toBe(before);
  });

  it('reúne saúde, números, cache e erros no acompanhamento', async () => {
    const { fetch } = live(
      dashboard({
        providers: [
          { provider: 'anilist', state: 'ok', checkedAt: null, lastSuccessAt: null, lastError: null, rateLimitedUntil: null },
          { provider: 'jikan', state: 'unavailable', checkedAt: null, lastSuccessAt: null, lastError: 'x', rateLimitedUntil: null },
        ],
        legacy: { tvmaze: { consent: true, autoEnrich: false }, tmdb: { configured: false, consent: false, autoEnrich: false } },
        cache: { entries: 12, bytes: 2048, imagesBytes: 1_048_576 },
        errors: [{ at: '2026-12-01T12:00:00Z', provider: 'jikan', message: 'Tempo esgotado.' }],
      }),
    );
    show(fetch);
    const monitor = await screen.findByRole('region', { name: 'Acompanhamento' });
    for (const text of ['Ainda não houve', 'Nenhuma pesquisa em andamento', 'Disponível', 'Indisponível', 'Ativo', 'Inativo']) {
      expect(within(monitor).getByText(text)).toBeInTheDocument();
    }
    expect(monitor).toHaveTextContent('2 KB · 12 entradas');
    expect(monitor).toHaveTextContent('Imagens: 1 MB');
    expect(monitor).toHaveTextContent('Tempo esgotado.');
    expect(monitor).toHaveTextContent('Imagens ausentes3');
  });
});
