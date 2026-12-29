import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Episode } from '@/lib/types';
import { EpisodeList } from './EpisodeList';

/** Episódio sintético. */
const episode = (number: number, extra: Partial<Episode> = {}): Episode => ({
  id: `e${number}`,
  seasonNumber: 4,
  number,
  absoluteNumber: null,
  title: `Teste ${number}`,
  overview: null,
  airDate: null,
  runtimeMinutes: 42,
  stillUrl: null,
  availability: 'AVAILABLE',
  progress: null,
  ...extra,
});

const show = (episodes: Episode[], canWatch = true) =>
  render(
    <MemoryRouter>
      <EpisodeList episodes={episodes} canWatch={canWatch} />
    </MemoryRouter>,
  );

describe('EpisodeList', () => {
  it('oferece assistir pelo link e explica quando o episódio está indisponível', () => {
    show([episode(1), episode(2, { availability: 'UNAVAILABLE' })]);
    expect(screen.getByRole('link', { name: 'Assistir episódio 1: Teste 1' })).toHaveAttribute('href', '/watch/episode/e1');
    expect(screen.queryByRole('link', { name: /episódio 2/ })).not.toBeInTheDocument();
    const blocked = screen.getByRole('button', { name: 'Assistir' });
    expect(blocked).toBeDisabled();
    expect(blocked).toHaveAccessibleDescription('Arquivo indisponível no momento.');
  });

  it('explica a falta de permissão', () => {
    show([episode(1)], false);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assistir' })).toHaveAccessibleDescription('Seu papel não permite assistir.');
  });

  it('mostra a miniatura quando ela existe', () => {
    const { container } = show([episode(7, { stillUrl: '/api/artwork/x' })]);
    expect(container.querySelector('img')).toHaveAttribute('src', '/api/artwork/x');
  });
});
