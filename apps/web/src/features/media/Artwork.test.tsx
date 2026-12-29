import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Artwork } from './Artwork';

describe('Artwork', () => {
  it('cai para o espaço reservado se a imagem falhar e tenta de novo quando a URL muda', () => {
    const view = render(<Artwork src="/api/artwork/a" title="Obra" alt="Capa de Obra" showTitle={false} />);
    fireEvent.error(screen.getByRole('img', { name: 'Capa de Obra' }));
    expect(screen.getByRole('img', { name: 'Capa de Obra' })).not.toHaveAttribute('src');
    expect(screen.getByText('O')).toBeInTheDocument();

    view.rerender(<Artwork src="/api/artwork/b" title="Obra" alt="Capa de Obra" showTitle={false} />);
    expect(screen.getByRole('img', { name: 'Capa de Obra' })).toHaveAttribute('src', '/api/artwork/b');
  });
});
