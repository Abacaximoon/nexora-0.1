import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHome, useMediaDetail } from './queries';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Respostas sintéticas, na ordem; a última se repete. */
function serve(...bodies: unknown[]) {
  let call = 0;
  const fetch = vi.fn(async () => new Response(JSON.stringify(bodies[Math.min(call++, bodies.length - 1)]), { status: 200 }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function setup(hook: () => unknown) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  renderHook(hook, { wrapper });
  return client;
}

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

const home = (...items: { id: string; posterUrl: string | null }[]) => ({
  sections: [{ id: 's', title: 's', layout: 'POSTER', items: items.map((item) => ({ ...item, backdropUrl: null, availability: 'AVAILABLE' })) }],
});

describe('espera pelas miniaturas', () => {
  it('para assim que a arte chega', async () => {
    const fetch = serve(home({ id: 'a', posterUrl: null }), home({ id: 'a', posterUrl: '/api/artwork/a' }));
    setup(() => useHome(true));
    await wait(30_000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('desiste depois do limite e volta a tentar quando surge um item novo', async () => {
    const fetch = serve(home({ id: 'a', posterUrl: null }));
    const client = setup(() => useHome(true));
    await wait(60_000);
    expect(fetch).toHaveBeenCalledTimes(9);

    fetch.mockImplementation(async () => new Response(JSON.stringify(home({ id: 'a', posterUrl: null }, { id: 'b', posterUrl: null }))));
    await act(async () => void client.invalidateQueries({ queryKey: ['home'] }));
    await wait(60_000);
    expect(fetch).toHaveBeenCalledTimes(18);
  });

  it('no detalhe de série, espera os quadros dos episódios disponíveis', async () => {
    const series = (stillUrl: string | null) => ({
      id: 'm',
      availability: 'AVAILABLE',
      posterUrl: '/api/artwork/p',
      backdropUrl: '/api/artwork/f',
      series: {
        seasons: [
          {
            episodes: [
              { id: 'e1', availability: 'AVAILABLE', stillUrl },
              { id: 'e2', availability: 'UNAVAILABLE', stillUrl: null },
            ],
          },
        ],
      },
    });
    const fetch = serve(series(null), series(null), series('/api/artwork/e1'));
    setup(() => useMediaDetail('m'));
    await wait(30_000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
