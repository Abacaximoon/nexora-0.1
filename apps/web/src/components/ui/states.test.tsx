import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NexoraMark } from '@/components/brand/NexoraLogo';
import { EmptyState, ErrorState } from './states';

describe('estados e marca', () => {
  it('EmptyState mostra título e descrição', () => {
    render(<EmptyState title="Biblioteca vazia" description="Sem mídias." />);
    expect(screen.getByRole('heading', { name: 'Biblioteca vazia' })).toBeInTheDocument();
    expect(screen.getByText('Sem mídias.')).toBeInTheDocument();
  });

  it('ErrorState permite tentar de novo', () => {
    const retry = vi.fn();
    render(<ErrorState error={new Error('Falhou')} onRetry={retry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('NexoraMark com título é uma imagem nomeada', () => {
    render(<NexoraMark title="Nexora" />);
    expect(screen.getByRole('img', { name: 'Nexora' })).toBeInTheDocument();
  });
});
