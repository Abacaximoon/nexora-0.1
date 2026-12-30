/** Contra o Wikidata e a Wikipédia reais. Só roda com NEXORA_LIVE_METADATA=1. */
import { describe, expect, it } from 'vitest';
import { createProviderHttp } from '../src/metadata/http';
import { wikidataAdapter } from '../src/metadata/providers/wikidata';
import type { EngineKind } from '../src/metadata/types';

const http = createProviderHttp(wikidataAdapter, {
  userAgent: 'Nexora/0.2.8 (teste local; identificação de metadados)',
});
const search = (title: string, kind: EngineKind, year: number | null = null) =>
  wikidataAdapter.search(http, { title, year, kind, language: 'pt-BR', fallbackLanguage: 'en' });
const fetchFull = (id: string) =>
  wikidataAdapter.fetch(http, id, { full: true, language: 'pt-BR', fallbackLanguage: 'en' });

describe.skipIf(process.env.NEXORA_LIVE_METADATA !== '1')('Wikidata ao vivo', { timeout: 90_000 }, () => {
  it.each([
    ['Cidade de Deus', 'movie', 2002],
    ['Bacurau', 'movie', 2019],
    ['Central do Brasil', 'movie', 1998],
    ['Breaking Bad', 'series', 2008],
    ['The Last of Us', 'series', 2023],
    ['Duna', 'movie', 2021],
  ] as const)('busca %s', async (title, kind, year) => {
    const found = await search(title, kind, year);
    console.log(title, found.map((c) => `${c.externalId} ${c.title} | ${c.originalTitle} | ${c.year} ${c.startDate}`));
    expect(found.map((candidate) => candidate.year)).toContain(year);
  });

  it('obra de filme brasileiro', async () => {
    const entry = await fetchFull('Q220741');
    console.log(JSON.stringify({ ...entry, attribution: undefined }));
    expect(entry).toMatchObject({ kind: 'movie', titles: { preferred: 'Cidade de Deus' }, complete: true });
    expect(entry.startDate).toMatch(/^2002-/);
    expect(entry.runtimeMinutes).toBeGreaterThan(100);
    expect(entry.genres.length).toBeGreaterThan(0);
    expect(entry.countries).toContain('Brasil');
    expect(entry.credits.some((c) => c.role === 'DIRECTOR')).toBe(true);
    expect(entry.credits.some((c) => c.role === 'ACTOR')).toBe(true);
    expect(entry.images.poster?.url).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
    expect(entry.overview).toContain('filme');
  });

  it('obra de série', async () => {
    const entry = await fetchFull('Q1079');
    console.log(JSON.stringify({ ...entry, attribution: undefined }));
    expect(entry).toMatchObject({ kind: 'series', status: 'Ended', startDate: '2008-01-20', complete: true });
    expect(entry.episodesCount).toBeGreaterThan(50);
    expect(entry.overview).toBeTruthy();
  });
});
