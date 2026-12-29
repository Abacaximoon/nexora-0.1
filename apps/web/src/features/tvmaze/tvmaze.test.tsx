import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { TvmazeSearchResult } from '@/lib/types';
import { SeriesCoverGuide, type SeriesCoverGuideProps } from './SeriesCoverGuide';
import { TvmazeAttribution } from './TvmazeAttribution';
import { TvmazeMatchDialog } from './TvmazeMatchDialog';
import { TvmazeSettingsCard, type TvmazeSettingsCardProps } from './TvmazeSettingsCard';

describe('atribuição do TVmaze', () => {
  it('cita a fonte, a licença e avisa sobre o idioma', () => {
    render(<TvmazeAttribution />);
    expect(screen.getByRole('link', { name: /TVmaze/ })).toHaveAttribute('href', 'https://www.tvmaze.com/');
    expect(screen.getByRole('link', { name: /CC BY-SA 4\.0/ })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/');
    expect(screen.getByText(/podem vir em inglês/)).toBeInTheDocument();
  });

  it('liga à página da obra só quando o endereço é do TVmaze', () => {
    const { rerender } = render(<TvmazeAttribution workUrl="https://www.tvmaze.com/shows/1/obra-sintetica" />);
    expect(screen.getByRole('link', { name: /TVmaze/ })).toHaveAttribute('href', 'https://www.tvmaze.com/shows/1/obra-sintetica');
    rerender(<TvmazeAttribution workUrl="https://www.tvmaze.com.invalid/x" />);
    expect(screen.getByRole('link', { name: /TVmaze/ })).toHaveAttribute('href', 'https://www.tvmaze.com/');
  });
});

const card = (extra: Partial<TvmazeSettingsCardProps> = {}) => {
  const props: TvmazeSettingsCardProps = {
    consent: false,
    autoEnrich: false,
    busy: false,
    job: null,
    onConsent: vi.fn(),
    onAutoEnrich: vi.fn(),
    onTest: vi.fn(),
    onFetchLibrary: vi.fn(),
    ...extra,
  };
  render(
    <TooltipProvider>
      <TvmazeSettingsCard {...props} />
    </TooltipProvider>,
  );
  return props;
};
const fetchButton = () => screen.getByRole('button', { name: 'Buscar séries do acervo' });
const consentBox = () => screen.getByRole('checkbox', { name: 'Autorizo o envio de dados ao TVmaze' });

describe('painel do TVmaze', () => {
  it('começa desligado, sem pedir chave, e explica o que é enviado', () => {
    const props = card();
    expect(consentBox()).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /Buscar séries novas/ })).toBeDisabled();
    expect(fetchButton()).toBeDisabled();
    expect(fetchButton()).toHaveAccessibleDescription(/Autorize o envio/);
    expect(screen.getByText(/Não precisa de cadastro nem de chave/)).toBeInTheDocument();
    expect(screen.getByText(/Caminhos, nomes de usuários e os vídeos não são enviados/)).toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    fireEvent.click(consentBox());
    expect(props.onConsent).toHaveBeenCalledWith(true);
  });

  it('só busca o acervo depois de confirmar, inclusive Não classificados', () => {
    const props = card({ consent: true });
    fireEvent.click(fetchButton());
    expect(props.onFetchLibrary).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Não classificados');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar e buscar' }));
    expect(props.onFetchLibrary).toHaveBeenCalledTimes(1);
  });

  it('conta as séries no singular e no plural', () => {
    card({ consent: true, counts: { total: 2, matched: 1, ambiguous: 1, notFound: 0, unlinked: 1, pending: 0 } });
    expect(screen.getByText(/2 séries/)).toHaveTextContent(
      '2 séries · 1 vinculada · 1 com mais de um resultado · 0 não encontradas · 1 desvinculada · 0 na fila',
    );
  });

  it('mostra o andamento e impede uma segunda busca', () => {
    card({ consent: true, job: { status: 'RUNNING', progress: 40 } });
    expect(screen.getByRole('progressbar', { name: 'Busca no TVmaze' })).toBeInTheDocument();
    expect(fetchButton()).toBeDisabled();
  });
});

const candidate = (tvmazeId: number, year: number, details: Partial<TvmazeSearchResult> = {}): TvmazeSearchResult => ({
  tvmazeId,
  url: `https://www.tvmaze.com/shows/${tvmazeId}/x`,
  title: 'Série Sintética',
  year,
  network: null,
  language: null,
  overview: null,
  posterUrl: null,
  ...details,
});

describe('escolha manual no TVmaze', () => {
  it('distingue refilmagens, corrige por título e ano e não carrega imagem externa', async () => {
    const search = vi.fn(async () => [
      candidate(1, 1978, { network: 'Canal A', posterUrl: '/api/metadata/preview/a.jpg' }),
      candidate(2, 2004, { network: 'Canal B', language: 'English', posterUrl: 'https://static.tvmaze.com/x.jpg' }),
    ]);
    const apply = vi.fn(async () => undefined);
    render(<TvmazeMatchDialog open onOpenChange={vi.fn()} initialTitle="Série Sintética" initialYear={null} search={search} apply={apply} />);
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Outra Série' } });
    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '2004' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByRole('radio', { name: /1978.*Canal A/ })).toBeInTheDocument();
    expect(search).toHaveBeenCalledWith({ query: 'Outra Série', year: 2004 });
    expect(Array.from(document.querySelectorAll('img'), (image) => image.getAttribute('src'))).toEqual(['/api/metadata/preview/a.jpg']);
    fireEvent.click(screen.getByRole('radio', { name: /2004.*Canal B.*English/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Usar este resultado' }));
    await waitFor(() => expect(apply).toHaveBeenCalledWith(expect.objectContaining({ tvmazeId: 2 })));
  });
});

const guide = (extra: Partial<SeriesCoverGuideProps> = {}) => {
  const props: SeriesCoverGuideProps = {
    enabled: false,
    canConfigure: false,
    settingsHref: '/admin/metadata',
    busy: false,
    onSearch: vi.fn(),
    ...extra,
  };
  render(
    <MemoryRouter>
      <SeriesCoverGuide {...props} />
    </MemoryRouter>,
  );
  return props;
};

describe('orientação para série sem capa', () => {
  it('leva quem administra à ativação', () => {
    guide({ canConfigure: true });
    expect(screen.getByRole('link', { name: 'Ativar busca no TVmaze' })).toHaveAttribute('href', '/admin/metadata');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('orienta quem não pode ativar, sem botão', () => {
    guide();
    expect(screen.getByText(/Peça a quem administra o servidor/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('com a busca ativa, abre a escolha do resultado', () => {
    const props = guide({ enabled: true });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar capa' }));
    expect(props.onSearch).toHaveBeenCalled();
  });
});