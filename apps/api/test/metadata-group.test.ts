/** Agrupamento de animes, com obras sintéticas. */
import { describe, expect, it } from 'vitest';
import {
  buildAnimeChain,
  cumulativeOffsets,
  mergeEpisodeInfo,
  resolveMappedEpisode,
  type ChainNode,
} from '../src/metadata/group';
import type { ProviderEpisode, ProviderRelation } from '../src/metadata/types';

const link = (relation: ProviderRelation['relation'], externalId: string): ProviderRelation => ({
  relation,
  externalId,
  format: 'TV',
  title: null,
  startDate: null,
  episodesCount: null,
});
const node = (id: string, startDate: string | null, relations: ProviderRelation[], extra: Partial<ChainNode> = {}) =>
  [id, { externalId: id, format: 'TV', episodesCount: 12, startDate, title: id, relations, ...extra }] as const;
const ids = (chain: ReturnType<typeof buildAnimeChain>) => chain.entries.map((entry) => entry.externalId);

const nodes = new Map<string, ChainNode>([
  node('1', '2001-01-01', [link('SEQUEL', '2'), link('SIDE_STORY', '9')]),
  node('2', '2003-01-01', [link('PREQUEL', '1'), link('SEQUEL', '3'), link('SEQUEL', '8')]),
  node('3', '2005-01-01', [link('PREQUEL', '2')]),
  node('8', '2004-01-01', [link('PREQUEL', '2')], { format: 'MOVIE' }),
  node('9', '2002-01-01', [], { format: 'OVA' }),
  // Relação sem volta: não entra.
  node('7', '1999-01-01', []),
]);

describe('buildAnimeChain', () => {
  it('ordena por data, com a âncora no meio, e ignora OVA e filme', () => {
    const chain = buildAnimeChain('2', nodes, 'group');
    expect(ids(chain)).toEqual(['1', '2', '3']);
    expect(chain.anchorSeason).toBe(2);
    expect(chain.entries.map((entry) => entry.seasonNumber)).toEqual([1, 2, 3]);
    expect(chain.entries.filter((entry) => entry.primary).map((entry) => entry.externalId)).toEqual(['2']);
  });

  it('separate fica só com a âncora', () => {
    expect(ids(buildAnimeChain('2', nodes, 'separate'))).toEqual(['2']);
    expect(ids(buildAnimeChain('9', nodes, 'group'))).toEqual(['9']);
  });

  it('usa a direção das relações quando falta a data', () => {
    const undated = new Map([node('b', null, [link('PREQUEL', 'a')]), node('a', null, [link('SEQUEL', 'b')])]);
    expect(ids(buildAnimeChain('b', undated, 'group'))).toEqual(['a', 'b']);
  });

  it('corta em 12, mantendo as mais próximas da âncora', () => {
    const long = new Map(
      Array.from({ length: 20 }, (_, index) =>
        node(String(index + 1), `${2000 + index}-01-01`, [
          ...(index > 0 ? [link('PREQUEL', String(index))] : []),
          ...(index < 19 ? [link('SEQUEL', String(index + 2))] : []),
        ]),
      ),
    );
    const chain = buildAnimeChain('10', long, 'group');
    expect(chain.entries).toHaveLength(12);
    expect(ids(chain)).toContain('10');
    expect(Number(ids(chain)[0])).toBeGreaterThanOrEqual(4);
  });
});

describe('episódios', () => {
  const entries = [25, 26, null].map((episodesCount, index) => ({ seasonNumber: index + 1, episodesCount }));
  const local = (seasonNumber: number, episodeNumber: number, absoluteNumber: number | null = null) => ({
    seasonNumber,
    episodeNumber,
    absoluteNumber,
    grouping: 'group' as const,
  });

  it('soma os episódios anteriores e desiste com total desconhecido no meio', () => {
    expect(cumulativeOffsets(entries)).toEqual([0, 25, 51]);
    expect(cumulativeOffsets([entries[2]!, entries[0]!])).toBeNull();
  });

  it('casa por temporada, por número absoluto e pela numeração corrida', () => {
    expect(resolveMappedEpisode(entries, local(2, 3))).toEqual({ entry: entries[1], episodeNumber: 3 });
    expect(resolveMappedEpisode(entries, local(9, 1, 30))).toEqual({ entry: entries[1], episodeNumber: 5 });
    expect(resolveMappedEpisode(entries, local(1, 152, 152))).toEqual({ entry: entries[2], episodeNumber: 101 });
    expect(resolveMappedEpisode(entries, local(4, 1))).toBeNull();
    expect(resolveMappedEpisode(entries, local(0, 1, 3))).toBeNull();
  });

  it('sem os totais, não adivinha o absoluto', () => {
    const unknown = [entries[2]!, { seasonNumber: 2, episodesCount: 12 }];
    expect(resolveMappedEpisode(unknown, local(5, 1, 30))).toBeNull();
  });

  it('separate casa pelo número do episódio, preferindo o absoluto que couber', () => {
    const one = [entries[0]!];
    expect(resolveMappedEpisode(one, { ...local(3, 4), grouping: 'separate' })?.episodeNumber).toBe(4);
    expect(resolveMappedEpisode(one, { ...local(1, 4, 7), grouping: 'separate' })?.episodeNumber).toBe(7);
    expect(resolveMappedEpisode(one, { ...local(1, 4, 90), grouping: 'separate' })?.episodeNumber).toBe(4);
  });

  it('completa o que falta no primário com os de suporte, na ordem', () => {
    const episode = (provider: string, values: Partial<ProviderEpisode>) => ({
      provider,
      seasonNumber: 1,
      episodeNumber: 1,
      absoluteNumber: null,
      title: null,
      originalTitle: null,
      overview: null,
      airDate: null,
      runtimeMinutes: null,
      rating: null,
      imageUrl: null,
      filler: null,
      recap: null,
      special: null,
      ...values,
    });
    const merged = mergeEpisodeInfo(episode('anilist', { title: 'A' }), [
      episode('jikan', { title: 'B', filler: false }),
      episode('kitsu', { filler: true, imageUrl: 'https://media.kitsu.app/x.jpg' }),
    ]);
    expect(merged).toMatchObject({ title: 'A', filler: false, imageProvider: 'kitsu' });
    expect(merged.sources).toMatchObject({ title: 'anilist', filler: 'jikan' });
  });
});
