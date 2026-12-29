/**
 * Opcional, contra o TVmaze público: `NEXORA_TVMAZE_PUBLIC_TEST=1`. Envia apenas o título público
 * "Ben 10" e o identificador 951; nenhum dado de instalação ou usuário.
 */
import { describe, expect, it } from 'vitest';
import { TvmazeClient } from '../src/tvmaze/client';
import { candidate, toWork } from '../src/tvmaze/details';
import { pickMatch } from '../src/tmdb/match';

describe.skipIf(process.env.NEXORA_TVMAZE_PUBLIC_TEST !== '1')('TVmaze público: Ben 10 (2005)', () => {
  const client = new TvmazeClient();

  it('a busca distingue a original do remake pelo ano', async () => {
    const found = (await client.search('Ben 10')).flatMap((entry) => (entry.show ? [candidate(entry.show)] : []));
    expect(pickMatch(found, { title: 'Ben 10', year: 2005 }, true)).toEqual({ status: 'MATCHED', id: 951 });
    expect(pickMatch(found, { title: 'Ben 10', year: null }, true)).toEqual({ status: 'AMBIGUOUS' });
  }, 30_000);

  it('a série traz temporadas, episódios, capa, fundo, gêneros, elenco e nota', async () => {
    const { work, seasons } = toWork(await client.show(951));
    expect(work.fields).toMatchObject({ title: 'Ben 10', year: 2005, firstAirDate: '2005-12-27' });
    expect(work.fields.genres).toContain('Animação');
    expect(work.fields.overview).not.toMatch(/<[a-z/]/i);
    expect(work.url).toMatch(/^https:\/\/www\.tvmaze\.com\/shows\/951\//);
    expect(work.rating!.average).toBeGreaterThan(0);
    expect(work.cast.length).toBeGreaterThan(0);
    expect(new Set(work.cast.map((c) => `${c.role}:${c.id}`)).size).toBe(work.cast.length);
    expect([...seasons.keys()]).toEqual(expect.arrayContaining([1, 2, 3, 4]));
    const first = seasons.get(1)!.episodes.get(1)!;
    expect(first.title).toBeTruthy();
    expect(work.posterPath).toBeTruthy();
    expect(work.backdropPath).toBeTruthy();
    const poster = await client.image(work.posterPath!);
    const still = await client.image(first.stillPath!);
    expect(poster.length).toBeGreaterThan(1000);
    expect(still.length).toBeGreaterThan(1000);
    const total = [...seasons.values()].reduce((sum, season) => sum + season.episodes.size, 0);
    console.log(`TVmaze 951: ${total} episódios em ${seasons.size} temporadas, ${work.cast.length} créditos.`);
  }, 60_000);
});
