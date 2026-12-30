import { describe, expect, it } from 'vitest';
import { providerLabel, resultSummary } from './jobs';

describe('resultSummary', () => {
  it('resume miniaturas geradas e as que ficaram sem imagem', () => {
    expect(resultSummary({ generated: ['episode:THUMBNAIL', 'series:POSTER', 'series:BACKDROP'], failed: [] })).toBe('3 imagens geradas');
    expect(resultSummary({ generated: ['media:POSTER'], failed: [] })).toBe('1 imagem gerada');
    expect(resultSummary({ generated: [], failed: ['episode:THUMBNAIL'] })).toBe('1 sem imagem');
    expect(resultSummary({ generated: ['media:POSTER', 'media:BACKDROP'], failed: ['x', 'y'] })).toBe('2 imagens geradas · 2 sem imagem');
    expect(resultSummary({ generated: [], failed: [], skipped: 'unavailable' })).toBeNull();
  });

  it('continua resumindo os outros trabalhos', () => {
    expect(resultSummary({ found: 0, indexed: 2, failed: 0, skipped: 1 })).toBe('0 encontrados · 2 indexados · 1 ignorados');
    expect(resultSummary({ mediaItemId: 'm' })).toBe('Mídia adicionada à biblioteca');
    expect(resultSummary({ inboxFileId: 'i' })).toBe('Enviado para a Caixa de entrada');
    expect(resultSummary({})).toBeNull();
    expect(resultSummary(null)).toBeNull();
  });

  it('nomeia o fornecedor informado pela tarefa', () => {
    expect(resultSummary({ outcome: 'matched' }, 'tvmaze')).toBe('Obra vinculada ao TVmaze');
    expect(resultSummary({ outcome: 'notFound' }, 'tvmaze')).toBe('Nada encontrado no TVmaze');
  });

  it('nomeia os provedores sem chave e usa texto de reserva para desconhecidos', () => {
    expect(resultSummary({ outcome: 'matched' }, 'anilist')).toBe('Obra vinculada ao AniList');
    expect(resultSummary({ outcome: 'notFound' }, 'auto')).toBe('Nada encontrado');
    expect(resultSummary({ outcome: 'matched' }, 'outro')).toBe('Obra vinculada ao provedor externo');
    expect(resultSummary({ outcome: 'matched' }, null)).toBe('Obra vinculada ao TMDB');
    expect(providerLabel('wikidata')).toBe('Wikidata e Wikipédia');
    expect(providerLabel('outro')).toBe('Provedor externo');
  });

  it('resume as tarefas do TMDB, de uma obra ou do acervo', () => {
    expect(resultSummary({ outcome: 'matched' })).toBe('Obra vinculada ao TMDB');
    expect(resultSummary({ outcome: 'ambiguous' })).toBe('Mais de um resultado: escolha na obra');
    expect(resultSummary({ outcome: 'notFound' })).toBe('Nada encontrado no TMDB');
    expect(resultSummary({ outcome: 'skipped' })).toBe('Obra ignorada');
    expect(resultSummary({ total: 6, matched: 2, ambiguous: 1, notFound: 1, skipped: 1, failed: 1 })).toBe(
      '6 obras · 2 vinculadas · 1 ambígua · 1 não encontrada · 1 ignorada · 1 com falha',
    );
    expect(resultSummary({ total: 1, matched: 0, ambiguous: 0, notFound: 0, skipped: 0, failed: 0 })).toBe('1 obra');
  });
});
