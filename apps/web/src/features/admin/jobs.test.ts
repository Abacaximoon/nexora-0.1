import { describe, expect, it } from 'vitest';
import { resultSummary } from './jobs';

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
});
