import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TmdbSettings } from '@/lib/types';
import { tmdbSettings } from './fixtures';
import { TmdbSettingsForm, type TmdbSettingsFormProps } from './TmdbSettingsForm';

// Interruptor e caixa de seleção do Radix medem o próprio tamanho; o jsdom não tem isso.
beforeEach(() =>
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  ),
);
afterEach(() => vi.unstubAllGlobals());

/** Valor sintético; não é uma credencial. */
const SECRET = 'credencial-sintetica-de-teste';

function setup(settings: Partial<TmdbSettings> = {}, extra: Partial<TmdbSettingsFormProps> = {}) {
  const props: TmdbSettingsFormProps = {
    settings: tmdbSettings(settings),
    pending: null,
    onSaveCredential: vi.fn(async () => true),
    onRemove: vi.fn(),
    onTest: vi.fn(),
    onConsent: vi.fn(),
    onAutoEnrich: vi.fn(),
    onReprocess: vi.fn(),
    ...extra,
  };
  render(<TmdbSettingsForm {...props} />, { wrapper: MemoryRouter });
  return props;
}

const ready = { configured: true, source: 'panel', credentialType: 'token', consent: true, ready: true } as const;
const field = () => screen.getByLabelText('Token de leitura ou chave da API');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const consent = () => screen.getByRole('checkbox', { name: 'Autorizo o envio de dados ao TMDB' });
const auto = () => screen.getByRole('switch', { name: /Buscar automaticamente/ });

describe('painel do TMDB', () => {
  it('sem credencial: campo mascarado, link para obtê-la e ações desligadas com explicação', () => {
    setup();
    expect(field()).toHaveAttribute('type', 'password');
    expect(field()).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByRole('link', { name: /Obter credencial/ })).toHaveAttribute('href', 'https://www.themoviedb.org/settings/api');
    expect(button('Salvar credencial')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Remover credencial' })).not.toBeInTheDocument();
    expect(button('Testar conexão')).toBeDisabled();
    expect(button('Testar conexão')).toHaveAccessibleDescription(/Salve uma credencial e autorize/);
    expect(button('Buscar dados do acervo')).toBeDisabled();
    expect(auto()).toBeDisabled();
    expect(consent()).not.toBeChecked();
  });

  it('explica o que sai do servidor com o texto do contrato', () => {
    setup();
    expect(screen.getByText(/somente o título, o ano e identificadores das obras/)).toHaveTextContent(
      'Caminhos, nomes de usuários e os vídeos não são enviados. O título pode ter sido obtido do nome do arquivo.',
    );
  });

  it('salva a credencial aparada e limpa o campo só quando o servidor aceita', async () => {
    const onSaveCredential = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    setup({}, { onSaveCredential });
    fireEvent.change(field(), { target: { value: `  ${SECRET}  ` } });
    fireEvent.click(button('Salvar credencial'));
    await waitFor(() => expect(onSaveCredential).toHaveBeenCalledWith(SECRET));
    expect(field()).toHaveValue(`  ${SECRET}  `);
    fireEvent.click(button('Salvar credencial'));
    await waitFor(() => expect(field()).toHaveValue(''));
  });

  it('consentimento e busca automática são escolhas separadas e explícitas', () => {
    const props = setup({ configured: true, source: 'panel' });
    expect(auto()).toBeDisabled();
    fireEvent.click(consent());
    expect(props.onConsent).toHaveBeenCalledWith(true);
    expect(props.onAutoEnrich).not.toHaveBeenCalled();
  });

  it('pronto: testa, liga o automático, informa a credencial salva e remove após confirmar', () => {
    const props = setup(ready);
    expect(field()).toHaveValue('');
    expect(field()).toHaveAccessibleDescription(/token de leitura salvo/i);
    fireEvent.click(button('Testar conexão'));
    fireEvent.click(auto());
    expect(props.onTest).toHaveBeenCalled();
    expect(props.onAutoEnrich).toHaveBeenCalledWith(true);
    fireEvent.click(button('Remover credencial'));
    expect(props.onRemove).not.toHaveBeenCalled();
    fireEvent.click(button('Remover'));
    expect(props.onRemove).toHaveBeenCalledTimes(1);
  });

  it('credencial definida no servidor não pode ser trocada nem removida pelo painel', () => {
    setup({ ...ready, source: 'env' });
    expect(screen.queryByLabelText('Token de leitura ou chave da API')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /credencial/i })).not.toBeInTheDocument();
    expect(screen.getByText(/definida no servidor/)).toBeInTheDocument();
  });

  it('avisa quando a credencial salva ficou ilegível e mostra o último erro', () => {
    setup({ credentialUnreadable: true, lastError: 'O TMDB está indisponível.' });
    expect(screen.getByText(/salve a credencial novamente/i)).toBeInTheDocument();
    expect(screen.getByText(/O TMDB está indisponível\./)).toBeInTheDocument();
  });

  it('reprocessa o acervo, inclusive Não classificados, depois de confirmar; atualizar vinculadas é opcional', () => {
    const props = setup(ready);
    fireEvent.click(button('Buscar dados do acervo'));
    expect(screen.getByRole('dialog')).toHaveTextContent('Não classificados');
    expect(props.onReprocess).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Atualizar também as já vinculadas' }));
    fireEvent.click(button('Enviar e buscar'));
    expect(props.onReprocess).toHaveBeenCalledWith(true);
  });

  it('mostra o andamento do lote e os totais, sem permitir outro lote', () => {
    setup({
      ...ready,
      activeJob: { jobId: 'j', status: 'RUNNING', progress: 40 },
      counts: { total: 10, matched: 6, ambiguous: 1, notFound: 2, unlinked: 0, pending: 1 },
    });
    expect(screen.getByRole('progressbar', { name: 'Busca no TMDB' })).toHaveAttribute('aria-valuenow', '40');
    expect(button('Buscar dados do acervo')).toBeDisabled();
    expect(screen.getByRole('group', { name: 'Situação do acervo' })).toHaveTextContent('6 vinculadas');
    expect(screen.getByRole('group', { name: 'Situação do acervo' })).toHaveTextContent('2 não encontradas');
  });
});
