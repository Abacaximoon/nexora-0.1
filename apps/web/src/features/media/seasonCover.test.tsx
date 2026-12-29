import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mediaDetail } from '@/features/tmdb/fixtures';
import { MediaPage } from '@/pages/MediaPage';
import { renderApp } from '@/testing/app';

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

async function seasonBlock(seriesPoster: string | null, season: { posterUrl: string | null; overview: string | null }) {
  const media = mediaDetail({
    type: 'SERIES',
    posterUrl: seriesPoster,
    series: { seasons: [{ id: 's', number: 1, title: null, episodeCount: 0, episodes: [], ...season }] },
  });
  renderApp(
    <Routes>
      <Route path="/media/:id" element={<MediaPage />} />
    </Routes>,
    { path: '/media/m', fetch: vi.fn(async () => new Response(JSON.stringify(media))) },
  );
  return screen.findByRole('region', { name: 'Episódios' });
}
const images = (region: HTMLElement) => Array.from(region.querySelectorAll('img'), (image) => image.getAttribute('src'));

describe('capa da temporada', () => {
  it('usa a capa própria quando existe', async () => {
    const region = await seasonBlock('/api/artwork/serie', { posterUrl: '/api/artwork/temporada', overview: null });
    expect(images(region)).toEqual(['/api/artwork/temporada']);
  });

  it('sem capa própria, usa o pôster da série ao lado da sinopse', async () => {
    const region = await seasonBlock('/api/artwork/serie', { posterUrl: null, overview: 'Sinopse sintética.' });
    expect(images(region)).toEqual(['/api/artwork/serie']);
    expect(within(region).getByText('Sinopse sintética.')).toBeInTheDocument();
  });

  it('sem capa nem sinopse, fica só o cabeçalho, sem caixa vazia', async () => {
    const region = await seasonBlock('/api/artwork/serie', { posterUrl: null, overview: null });
    expect(images(region)).toEqual([]);
    expect(region.querySelector('.aspect-2\\/3')).toBeNull();
  });

  it('sem nenhum pôster, mostra só a sinopse', async () => {
    const region = await seasonBlock(null, { posterUrl: null, overview: 'Sinopse sintética.' });
    expect(region.querySelector('.aspect-2\\/3')).toBeNull();
  });
});