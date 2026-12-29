import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from '@/pages/SettingsPage';
import { renderApp } from '@/testing/app';
import { TmdbAttribution } from './TmdbAttribution';

afterEach(() => vi.unstubAllGlobals());

/** Redação exigida pelo TMDB; não traduzir. */
const NOTICE = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';

describe('atribuição ao TMDB', () => {
  it('traz o aviso exato em inglês e o logo local com link para o TMDB', () => {
    render(<TmdbAttribution />);
    expect(screen.getByText(NOTICE)).toHaveAttribute('lang', 'en');
    const link = screen.getByRole('link', { name: 'The Movie Database (TMDB)' });
    expect(link).toHaveAttribute('href', 'https://www.themoviedb.org');
    expect(link).toHaveAttribute('rel', 'noreferrer');
    const logo = within(link).getByRole('img', { name: 'The Movie Database (TMDB)' });
    // Arquivo empacotado com o app, nunca buscado em servidor externo.
    expect(logo.getAttribute('src')).not.toMatch(/^https?:/);
  });

  it('aparece em Configurações, dentro de Sobre, como créditos', () => {
    renderApp(
      <SettingsPage />,
      { permissions: [] },
    );
    const credits = screen.getByRole('region', { name: 'Créditos' });
    expect(within(credits).getByText(NOTICE)).toBeInTheDocument();
  });
});
