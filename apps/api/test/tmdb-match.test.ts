import { describe, expect, it } from 'vitest';
import { applyFields, revertFields } from '../src/tmdb/fields';
import { looksPersonal, pickMatch, type Candidate } from '../src/tmdb/match';

// Títulos e ids sintéticos.
const candidate = (id: number, title: string, year: number | null, originalTitle: string | null = null): Candidate => ({
  id,
  title,
  originalTitle,
  year,
});

describe('correspondência automática', () => {
  const wanted = (title: string, year: number | null) => ({ title, year });

  it('aceita um único título exato, ignorando acentos, caixa e pontuação', () => {
    const results = [candidate(1, 'Ação: o Início', 2001), candidate(2, 'Ação Final', 2001)];
    expect(pickMatch(results, wanted('acao o inicio', 2001), true)).toEqual({ status: 'MATCHED', id: 1 });
  });

  it('aceita pelo título original', () => {
    expect(pickMatch([candidate(1, 'Obra Traduzida', 1999, 'Synthetic Work')], wanted('Synthetic Work', 1999), true))
      .toEqual({ status: 'MATCHED', id: 1 });
  });

  it('com ano informado, ano diferente ou ausente não serve', () => {
    const results = [candidate(1, 'Obra', 2000), candidate(2, 'Obra', null)];
    expect(pickMatch(results, wanted('Obra', 1999), true)).toEqual({ status: 'NOT_FOUND' });
  });

  it('não escolhe entre dois candidatos iguais', () => {
    const results = [candidate(1, 'Obra', 2000), candidate(2, 'Obra', 2000)];
    expect(pickMatch(results, wanted('Obra', 2000), true)).toEqual({ status: 'AMBIGUOUS' });
    expect(pickMatch([candidate(1, 'Obra', 1990), candidate(2, 'Obra', 2000)], wanted('Obra', null), true))
      .toEqual({ status: 'AMBIGUOUS' });
  });

  it('com resultados além dos lidos, um único exato ainda é ambíguo', () => {
    expect(pickMatch([candidate(1, 'Obra', 2000)], wanted('Obra', null), false)).toEqual({ status: 'AMBIGUOUS' });
  });

  it('parecido não é igual', () => {
    expect(pickMatch([candidate(1, 'Obra 2', 2000)], wanted('Obra', 2000), true)).toEqual({ status: 'NOT_FOUND' });
    expect(pickMatch([], wanted('Obra', 2000), true)).toEqual({ status: 'NOT_FOUND' });
  });

  it.each(['VID_20240101_101010', 'IMG 4321', 'PXL_20240101', '2024-01-01 10.20.30', 'Vídeo sem título',
    'WhatsApp Video 2024-01-01', 'Screen Recording 3', 'Gravação de tela', ''])(
    'nome de gravação pessoal não é enviado: %s',
    (title) => expect(looksPersonal(title)).toBe(true),
  );

  it.each(['1917', '2001 Uma Odisseia', 'Videodrome', 'Imagem e Ação', '12 Homens'])('título de obra: %s', (title) =>
    expect(looksPersonal(title)).toBe(false),
  );
});

describe('preservação de campos', () => {
  const local = { title: 'obra', year: null as number | null, overview: null as string | null, genres: [] as string[] };
  const remote = { title: 'Obra Oficial', year: 2000, overview: 'Sinopse sintética', genres: ['Drama'] };

  it('preenche o que falta e troca o título, guardando o que havia antes', () => {
    const result = applyFields(local, remote, { locked: [], manual: false });
    expect(result.values).toEqual(remote);
    expect(result.original).toEqual(local);
    expect(result.applied).toEqual(remote);
  });

  it('campo travado nunca muda', () => {
    const result = applyFields(local, remote, { locked: ['title', 'genres'], manual: true });
    expect(result.values).toMatchObject({ title: 'obra', genres: [], year: 2000 });
    expect(result.applied).not.toHaveProperty('title');
    expect(result.original).not.toHaveProperty('genres');
  });

  it('automático não troca texto que já existe; manual troca', () => {
    const mine = { ...local, overview: 'minha sinopse', year: 1999, genres: ['Meu'] };
    expect(applyFields(mine, remote, { locked: [], manual: false }).values).toMatchObject({
      overview: 'minha sinopse',
      year: 1999,
      genres: ['Meu'],
    });
    expect(applyFields(mine, remote, { locked: [], manual: true }).values).toMatchObject({
      overview: 'Sinopse sintética',
      year: 2000,
      genres: ['Drama'],
    });
  });

  it('valor vazio do TMDB não apaga o que existe', () => {
    const mine = { ...local, overview: 'minha' };
    const result = applyFields(mine, { ...remote, overview: null, genres: [] }, { locked: [], manual: true });
    expect(result.values).toMatchObject({ overview: 'minha', genres: [] });
    expect(result.applied).not.toHaveProperty('overview');
  });

  it('desfazer restaura só o que continua igual ao que o TMDB gravou', () => {
    const current = { ...remote, overview: 'editada depois', genres: ['Drama'] };
    expect(revertFields(current, { original: local, applied: remote })).toEqual({
      title: 'obra',
      year: null,
      overview: 'editada depois',
      genres: [],
    });
    expect(revertFields(current, null)).toEqual(current);
  });
});
