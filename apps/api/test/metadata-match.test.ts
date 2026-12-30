/** Casamento de candidatos. Todas as obras aqui são sintéticas. */
import { describe, expect, it } from 'vitest';
import { chooseMatch, scoreCandidate, type MatchQuery } from '../src/metadata/match';
import type { ProviderCandidate } from '../src/metadata/types';

const candidate = (externalId: string, title: string, year: number | null, extra: Partial<ProviderCandidate> = {}) =>
  ({
    provider: 'anilist',
    externalId,
    title,
    originalTitle: null,
    year,
    overview: null,
    format: null,
    imageUrl: null,
    url: null,
    ...extra,
  }) satisfies ProviderCandidate;
const query = (title: string, year: number | null, extra: Partial<MatchQuery> = {}): MatchQuery => ({
  title,
  year,
  kind: 'anime',
  ...extra,
});

describe('scoreCandidate', () => {
  it('pontua título exato sem acentos nem pontuação, contido, tokens e parcial', () => {
    const score = (name: string) => scoreCandidate(candidate('1', name, null), query('Torre de Açúcar', null));
    expect(score('torre de acucar!')).toMatchObject({ titleScore: 1, exact: true });
    expect(score('Torre de Açúcar: O Retorno')).toMatchObject({ titleScore: 0.85, exact: false });
    expect(score('De Açúcar Torre').titleScore).toBe(0.75);
    expect(score('Torre Vermelha').titleScore).toBeLessThan(0.5);
    expect(score('Outra Coisa').titleScore).toBe(0);
  });

  it('compara título original e aliases dos dois lados', () => {
    const found = candidate('1', 'Iron Garden', null, { originalTitle: '鉄の庭', aliases: ['Tetsu no Niwa'] });
    expect(scoreCandidate(found, query('Tetsu no Niwa', null)).exact).toBe(true);
    expect(scoreCandidate(found, query('Jardim', null, { aliases: ['Iron Garden'] })).exact).toBe(true);
  });

  it('bonifica o ano, tolera um de diferença e derruba o resto', () => {
    const score = (year: number | null) => scoreCandidate(candidate('1', 'Farol', year), query('Farol', 2010));
    expect(score(2010)).toMatchObject({ yearScore: 1, score: 1.12 });
    expect(score(2011).yearScore).toBe(0.5);
    expect(score(2011).score).toBeCloseTo(1.04);
    expect(score(2014).score).toBeCloseTo(0.3);
    expect(score(null).score).toBe(1);
  });

  it('considera formatos preferidos e evitados', () => {
    const rules = { preferFormats: ['TV'], avoidFormats: ['OVA'] };
    expect(scoreCandidate(candidate('1', 'Farol', null, { format: 'TV' }), query('Farol', null, rules)).score).toBeCloseTo(1.06);
    expect(scoreCandidate(candidate('1', 'Farol', null, { format: 'OVA' }), query('Farol', null, rules)).score).toBeCloseTo(0.9);
  });
});

describe('chooseMatch', () => {
  it('em remakes, o ano local decide', () => {
    const list = [candidate('2', 'Farol', 2016), candidate('1', 'Farol', 2005)];
    expect(chooseMatch(list, query('Farol', 2005))).toMatchObject({ status: 'MATCHED', best: { externalId: '1' } });
    expect(chooseMatch(list, query('Farol', 2016))).toMatchObject({ status: 'MATCHED', best: { externalId: '2' } });
  });

  it('sem ano local, homônimos ficam ambíguos e o título único exato casa', () => {
    const list = [candidate('1', 'Farol', 2005, { format: 'TV' }), candidate('2', 'Farol', 2016, { format: 'OVA' })];
    const rules = { preferFormats: ['TV'], avoidFormats: ['OVA'] };
    expect(chooseMatch(list, query('Farol', null, rules)).status).toBe('AMBIGUOUS');
    expect(chooseMatch([list[0]!, candidate('3', 'Farol Azul', 2001)], query('Farol', null)).status).toBe('MATCHED');
    expect(chooseMatch([candidate('3', 'Farol Azul', 2001)], query('Farol', null)).status).toBe('AMBIGUOUS');
  });

  it('nunca casa sozinho com dois anos de diferença e exige margem', () => {
    expect(chooseMatch([candidate('1', 'Farol', 2001)], query('Farol', 2010)).status).toBe('NOT_FOUND');
    const tie = [candidate('1', 'Farol', 2010), candidate('2', 'Farol', 2010)];
    expect(chooseMatch(tie, query('Farol', 2010))).toMatchObject({ status: 'AMBIGUOUS', best: { externalId: '1' } });
  });

  it('devolve NOT_FOUND sem nada parecido e limita as alternativas', () => {
    expect(chooseMatch([], query('Farol', null))).toEqual({ status: 'NOT_FOUND', best: null, alternatives: [] });
    expect(chooseMatch([candidate('1', 'Outra', 2000)], query('Farol', null)).status).toBe('NOT_FOUND');
    const many = Array.from({ length: 8 }, (_, index) => candidate(String(index), 'Farol', null));
    expect(chooseMatch(many, query('Farol', null)).alternatives).toHaveLength(5);
  });
});
