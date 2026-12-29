import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeRoute } from '@/pages/HomeRoute';
import { renderApp, testLibrary, type AppOptions } from '@/testing/app';
import { AppShell } from './AppShell';

beforeEach(() => vi.stubGlobal('scrollTo', () => undefined));
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

// ScrollRestoration exige um data router.
vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  ScrollRestoration: () => null,
}));

const app = (options: AppOptions) =>
  renderApp(
    <Routes>
      <Route path="/" element={<AppShell />}>
        <Route index element={<HomeRoute />} />
      </Route>
    </Routes>,
    { permissions: ['library.view', 'library.manage'], libraries: [testLibrary('l')], ...options },
  );

/** Ids do Radix/React e o quadro da animação de entrada mudam entre montagens; o resto precisa ser igual. */
const markup = (html: string) =>
  html.replace(/(radix-)?«r[0-9a-z]+»|(radix-)?:r[0-9a-z]+:/g, 'id').replace(/ style="opacity:[^"]*"/g, '');

describe('as duas interfaces usam o mesmo entorno', () => {
  it.each(['MINIMAL', 'BETA'] as const)('%s: menu lateral fixável, busca no topo e saudação', async (variant) => {
    app({ variant });
    expect(await screen.findByRole('heading', { level: 1, name: 'Olá, Pessoa' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buscar no acervo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^(Desafixar menu|Fixar menu aberto)$/ })).toBeInTheDocument();
  });

  it('monta exatamente a mesma página na Beta e na Minimalista', async () => {
    const render = async (variant: 'MINIMAL' | 'BETA') => {
      const view = app({ variant });
      await screen.findByRole('heading', { level: 1, name: 'Olá, Pessoa' });
      await screen.findByRole('link', { name: /Biblioteca l/, current: false });
      const html = markup(view.container.innerHTML);
      view.unmount();
      return html;
    };
    expect(await render('BETA')).toBe(await render('MINIMAL'));
  });
});
