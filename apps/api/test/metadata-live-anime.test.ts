/** Contra as APIs reais do AniList e do Kitsu. Só roda com NEXORA_LIVE_METADATA=1. */
import { describe, expect, it } from 'vitest';
import { createProviderHttp } from '../src/metadata/http';
import { anilistAdapter } from '../src/metadata/providers/anilist';
import { kitsuAdapter } from '../src/metadata/providers/kitsu';
import type { ProviderAdapter, ProviderEntry } from '../src/metadata/types';

const client = (adapter: ProviderAdapter) => createProviderHttp(adapter, { userAgent: 'Nexora/0.2.8 (test)' });

/** Resumo do que veio, para registrar no relatório. */
function report(entry: ProviderEntry) {
  const episodes = entry.seasons[0]!.episodes;
  console.log(
    JSON.stringify({
      provider: entry.provider,
      id: entry.externalId,
      titles: { ...entry.titles, synonyms: entry.titles.synonyms.length },
      format: entry.format,
      status: entry.status,
      dates: [entry.startDate, entry.endDate],
      episodesCount: entry.episodesCount,
      listed: episodes.length,
      first: episodes[0],
      last: episodes.at(-1)?.episodeNumber,
      withImage: episodes.filter((e) => e.imageUrl).length,
      genres: entry.genres,
      studios: entry.studios,
      ageRating: entry.ageRating,
      rating: entry.ratings[0]?.value,
      images: [entry.images.poster?.url, entry.images.backdrop?.url],
      credits: entry.credits.map((c) => `${c.role}:${c.name}${c.character ? ` (${c.character})` : ''}`),
      relations: entry.relations.length,
      next: entry.nextEpisode,
      externalIds: entry.externalIds,
      trailers: entry.trailers,
    }),
  );
}

describe.skipIf(process.env.NEXORA_LIVE_METADATA !== '1')('APIs reais de anime', { timeout: 120_000 }, () => {
  const host = (url: string) => new URL(url).hostname;

  it('AniList: busca e detalhes', async () => {
    const http = client(anilistAdapter);
    const found = await anilistAdapter.search(http, { title: 'Attack on Titan', year: 2013, kind: 'anime' });
    console.log(found.map((c) => `${c.externalId} ${c.format} ${c.year} ${c.title}`));
    expect(found.find((c) => c.externalId === '16498')).toMatchObject({ year: 2013, format: 'TV' });

    const titan = await anilistAdapter.fetch(http, '16498', { full: true });
    report(titan);
    expect(titan.episodesCount).toBe(25);
    expect(host(titan.images.poster!.url)).toBe('s4.anilist.co');
    expect(host(titan.images.backdrop!.url)).toBe('s4.anilist.co');
    expect(titan.relations).toContainEqual(expect.objectContaining({ relation: 'SEQUEL', externalId: '20958' }));
    expect(titan.seasons[0]!.episodes.filter((e) => e.imageUrl).length).toBeGreaterThanOrEqual(12);
    expect(titan.credits.some((c) => c.role === 'DIRECTOR')).toBe(true);
    expect(titan.credits.some((c) => c.role === 'ACTOR' && c.character)).toBe(true);
    expect(titan.nextEpisode).toBeNull();

    const piece = await anilistAdapter.fetch(http, '21', { full: true });
    report(piece);
    expect(piece.seasons[0]!.episodes.length).toBeGreaterThan(50);
    if (piece.status === 'RELEASING') console.log('One Piece em exibição; próximo:', piece.nextEpisode);

    const sequel = await anilistAdapter.fetch(http, '20958', { full: true });
    report(sequel);
    // O AniList devolve aqui os 25 episódios da 1ª temporada: não podem ser atribuídos à 2ª (12).
    expect(sequel.seasons[0]!.episodes).toEqual([]);

    const movies = await anilistAdapter.search(http, { title: 'Your Name', year: 2016, kind: 'movie' });
    expect(movies.length).toBeGreaterThan(0);
    expect(movies.every((c) => c.format === 'MOVIE')).toBe(true);

    const frieren = await anilistAdapter.search(http, { title: 'Sousou no Frieren', year: 2023, kind: 'anime' });
    console.log(frieren.map((c) => `${c.externalId} ${c.format} ${c.year} ${c.title}`));
    expect(frieren.some((c) => c.year === 2023 && /frieren/i.test(c.title))).toBe(true);
  });

  it('Kitsu: busca, detalhes, episódios e mappings', async () => {
    const http = client(kitsuAdapter);
    const found = await kitsuAdapter.search(http, { title: 'Attack on Titan', year: 2013, kind: 'anime' });
    console.log(found.map((c) => `${c.externalId} ${c.format} ${c.year} ${c.title}`));
    const entry = await kitsuAdapter.fetch(http, found[0]!.externalId, { full: true });
    report(entry);
    const episodes = entry.seasons[0]!.episodes;
    expect(episodes.length).toBeGreaterThanOrEqual(12);
    expect(host(episodes[0]!.imageUrl!)).toBe('media.kitsu.app');
    expect(episodes[0]!.title).toBeTruthy();
    expect(entry.externalIds?.mal).toBe('16498');
    expect(entry.studios.length).toBeGreaterThan(0);
  });
});
