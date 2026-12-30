/**
 * Motor de metadados com banco falso em memória e provedores sintéticos: nada aqui é dado real.
 */
import { Prisma, type PrismaClient } from '@nexora/database';
import type { EngineProviderId } from '@nexora/shared';
import { describe, expect, it } from 'vitest';
import { MetadataEngine } from '../src/metadata/engine';
import type { MetadataImageStore } from '../src/metadata/images';
import { mappedEpisodeFields, normalizeEpisode, planFields, revertRow, supportTarget } from '../src/metadata/plan';
import type { ProviderAdapter, ProviderCandidate, ProviderEntry, ProviderEpisode } from '../src/metadata/types';

// ---------------------------------------------------------------- funções puras

describe('regras de preenchimento', () => {
  const current = { title: 'Arquivo', overview: null, year: 2001, genres: [] as string[] };
  const remote = Object.fromEntries(
    Object.entries({ title: 'Remoto', overview: 'Resumo', year: 1999, genres: ['A'] }).map(([field, value]) => [
      field,
      { value, source: 'kitsu' as const, externalId: '1' },
    ]),
  );
  const names = (rules: Partial<Parameters<typeof planFields>[2]>) =>
    planFields(current, remote, { locked: [], ledger: [], manualLink: false, preserveManual: true, ...rules }).map(
      (change) => change.field,
    );
  const manual = [{ field: 'year', value: 2001, originalValue: null, source: 'manual' }];

  it('automático só completa; escolha manual substitui, menos o protegido', () => {
    expect(names({})).toEqual(['overview', 'genres']);
    expect(names({ manualLink: true })).toEqual(['title', 'overview', 'year', 'genres']);
    expect(names({ manualLink: true, locked: ['title'], ledger: manual })).toEqual(['overview', 'genres']);
    expect(names({ manualLink: true, ledger: manual, preserveManual: false })).toContain('year');
  });

  it('episódio: título só é trocado se veio dos arquivos ou do motor; absoluto local nunca', () => {
    const row = { title: 'Meu título', overview: null, absoluteNumber: 7 };
    const next = { title: 'Remoto', overview: 'Resumo', absoluteNumber: 30 };
    expect(mappedEpisodeFields(row, next, { manualLink: false }).changes).toEqual({ overview: 'Resumo' });
    expect(mappedEpisodeFields(row, next, { manualLink: true }).changes).toEqual({ overview: 'Resumo' });
    const linked = mappedEpisodeFields(row, next, { manualLink: true, titleFromFile: true });
    expect(linked.changes).toEqual({ title: 'Remoto', overview: 'Resumo' });
    expect(linked.reverts.title).toEqual({ from: 'Meu título', to: 'Remoto' });
    expect(revertRow({ title: 'Remoto', overview: 'Editado' }, linked.reverts)).toEqual({ title: 'Meu título' });
    const again = mappedEpisodeFields({ title: 'Remoto' }, { title: 'Outro' }, { manualLink: true, previous: linked.reverts });
    expect(again.reverts.title).toEqual({ from: 'Meu título', to: 'Outro' });
  });

  it('converte a nota do MAL e descarta título genérico', () => {
    const episode = { title: 'Episode 3', rating: 4.5 } as ProviderEpisode;
    expect(normalizeEpisode(episode, 'jikan')).toMatchObject({ title: null, rating: 9 });
  });

  it('suporte de outra época não entra na cadeia', () => {
    const chain = [{ externalId: '1', startDate: '2001-01-01', episodesCount: 2, primary: true }] as never[];
    expect(supportTarget({ startDate: '2015-01-01', episodesCount: 9 } as ProviderEntry, chain)).toBeNull();
    expect(supportTarget({ startDate: '2001-04-01', episodesCount: 9 } as ProviderEntry, chain)).toBe(chain[0]);
  });
});

// ---------------------------------------------------------------- banco falso

interface Row {
  id: string;
  [name: string]: unknown;
}
const clean = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value === Prisma.DbNull ? null : value]));

function database(item: Record<string, unknown>, settings: object = { consent: true }) {
  let sequence = 0;
  const id = () => `id-${(sequence += 1)}`;
  const db = {
    item,
    settings: settings as unknown,
    rows: [] as Row[],
    fields: [] as Row[],
    artwork: [] as Row[],
    history: [] as Row[],
    people: [] as Row[],
    credits: [] as Row[],
    genres: [] as Row[],
    itemGenres: [] as string[],
  };
  const seasons = () => ((db.item.series as { seasons: Row[] } | null)?.seasons ?? []) as (Row & { episodes: Row[] })[];
  const load = () =>
    structuredClone({
      ...db.item,
      externalMetadata: db.rows,
      metadataFields: db.fields,
      artwork: db.artwork.filter((a) => a.mediaItemId === db.item.id),
      genres: db.itemGenres.map((genreId) => ({ genre: db.genres.find((g) => g.id === genreId)! })),
      series: db.item.series
        ? {
            ...(db.item.series as object),
            seasons: seasons().map((season) => ({
              ...season,
              artwork: db.artwork.filter((a) => a.seasonId === season.id),
              episodes: season.episodes.map((e) => ({ ...e, artwork: db.artwork.filter((a) => a.episodeId === e.id) })),
            })),
          }
        : null,
    });
  const owned = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) =>
      value && typeof value === 'object' && 'in' in value
        ? (value as { in: unknown[] }).in.includes(row[key])
        : row[key] === value,
    );
  const provider = (where: { mediaItemId_provider: { provider: string } }) => where.mediaItemId_provider.provider;
  const prisma = {
    $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
    $executeRaw: async () => 0,
    serverSetting: {
      findUnique: async () => ({ value: db.settings }),
      upsert: async ({ update }: { update: { value: unknown } }) => void (db.settings = structuredClone(update.value)),
    },
    metadataCacheEntry: { findUnique: async () => null, upsert: async () => undefined },
    mediaItem: {
      findUnique: async ({ where }: { where: { id: string } }) => (where.id === db.item.id ? load() : null),
      update: async ({ data }: { data: object }) => void Object.assign(db.item, data),
    },
    movie: { upsert: async ({ update }: { update: object }) => void (db.item.movie = update) },
    series: { update: async ({ data }: { data: object }) => void Object.assign(db.item.series as object, data) },
    season: {
      update: async ({ where, data }: { where: { id: string }; data: object }) =>
        void Object.assign(seasons().find((s) => s.id === where.id)!, data),
    },
    episode: {
      update: async ({ where, data }: { where: { id: string }; data: object }) =>
        void Object.assign(seasons().flatMap((s) => s.episodes).find((e) => e.id === where.id)!, data),
    },
    externalMetadata: {
      upsert: async ({ where, create }: { where: never; create: Record<string, unknown> }) => {
        db.rows = db.rows.filter((row) => row.provider !== provider(where));
        db.rows.push({ id: id(), ...structuredClone(create) });
      },
      deleteMany: async ({ where }: { where: { provider: { in: string[] } } }) =>
        void (db.rows = db.rows.filter((row) => !where.provider.in.includes(row.provider as string))),
    },
    metadataField: {
      upsert: async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const row = db.fields.find((f) => f.field === create.field);
        if (row) Object.assign(row, clean(update));
        else db.fields.push({ id: id(), externalId: null, confidence: null, updatedAt: new Date(), ...clean(create) });
      },
      delete: async ({ where }: { where: { mediaItemId_field: { field: string } } }) =>
        void (db.fields = db.fields.filter((f) => f.field !== where.mediaItemId_field.field)),
      update: async ({ where, data }: { where: { mediaItemId_field: { field: string } }; data: object }) =>
        void Object.assign(db.fields.find((f) => f.field === where.mediaItemId_field.field)!, data),
    },
    metadataHistory: {
      create: async ({ data }: { data: Record<string, unknown> }) =>
        void db.history.unshift({ id: id(), createdAt: new Date(), ...structuredClone(data) }),
      findMany: async ({ skip = 0 }) => db.history.slice(skip),
      findFirst: async ({ where }: { where: { id: string } }) => db.history.find((h) => h.id === where.id) ?? null,
      deleteMany: async () => undefined,
    },
    artwork: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => db.artwork.filter((a) => owned(a, where)),
      create: async ({ data }: { data: Record<string, unknown> }) =>
        void db.artwork.push({ id: id(), remoteUrl: null, language: null, ...data }),
      createMany: async ({ data }: { data: Row[] }) => void db.artwork.push(...data),
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        void (db.artwork = db.artwork.filter((a) => !where.id.in.includes(a.id))),
    },
    genre: {
      createMany: async ({ data }: { data: { slug: string; name: string }[] }) => {
        for (const genre of data) if (!db.genres.some((g) => g.slug === genre.slug)) db.genres.push({ id: id(), ...genre });
      },
      findMany: async ({ where }: { where: { slug: { in: string[] } } }) =>
        db.genres.filter((g) => where.slug.in.includes(g.slug as string)),
    },
    mediaItemGenre: {
      deleteMany: async () => void (db.itemGenres = []),
      createMany: async ({ data }: { data: { genreId: string }[] }) =>
        void (db.itemGenres = data.map((entry) => entry.genreId)),
    },
    person: {
      createMany: async ({ data }: { data: { externalId: string }[] }) =>
        void db.people.push(...data.map((person) => ({ id: id(), ...person }))),
      findMany: async ({ where }: { where: { externalId: { in: string[] } } }) =>
        db.people.filter((p) => where.externalId.in.includes(p.externalId as string)),
      deleteMany: async () => undefined,
    },
    credit: {
      count: async () => db.credits.length,
      createMany: async ({ data }: { data: Record<string, unknown>[] }) =>
        void db.credits.push(...data.map((credit) => ({ id: id(), ...credit }))),
      deleteMany: async () => void (db.credits = []),
    },
  };
  return { db, prisma: prisma as unknown as PrismaClient, seasons };
}

// ---------------------------------------------------------------- provedores sintéticos

const HOSTS = ['img.example'];

function work(provider: EngineProviderId, externalId: string, extra: Partial<ProviderEntry> = {}): ProviderEntry {
  return {
    provider,
    externalId,
    url: `https://example.invalid/${externalId}`,
    format: 'TV',
    kind: 'anime',
    episodesCount: 2,
    startDate: '2001-04-01',
    endDate: null,
    status: 'FINISHED',
    titles: { preferred: 'Obra Sintética', romaji: null, english: null, native: null, synonyms: [] },
    overview: `Resumo de ${provider}`,
    tagline: null,
    genres: ['Aventura'],
    studios: ['Estúdio Sintético'],
    countries: [],
    ageRating: null,
    runtimeMinutes: 24,
    ratings: [],
    images: { poster: { url: `https://img.example/${externalId}.jpg`, width: null, height: null, language: null }, backdrop: null, logo: null },
    credits: [],
    seasons: [],
    relations: [],
    nextEpisode: null,
    attribution: { provider, name: provider, url: 'https://example.invalid', license: 'teste', licenseUrl: null, text: provider },
    complete: true,
    ...extra,
  };
}

const episode = (episodeNumber: number, extra: Partial<ProviderEpisode> = {}): ProviderEpisode => ({
  seasonNumber: 1,
  episodeNumber,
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
  ...extra,
});

function adapter(id: EngineProviderId, entries: ProviderEntry[], searchIds: string[] = [entries[0]?.externalId ?? '']) {
  const calls: string[] = [];
  const value: ProviderAdapter = {
    id,
    name: id,
    kinds: id === 'wikidata' ? ['movie', 'series'] : ['anime'],
    hosts: ['example.invalid'],
    imageHosts: HOSTS,
    attribution: work(id, '0').attribution,
    search: async () => {
      calls.push('search');
      return entries
        .filter((entry) => searchIds.includes(entry.externalId))
        .map(
          (entry): ProviderCandidate => ({
            provider: id,
            externalId: entry.externalId,
            title: entry.titles.preferred,
            originalTitle: null,
            year: Number(entry.startDate!.slice(0, 4)),
            overview: null,
            format: entry.format,
            imageUrl: null,
            url: null,
          }),
        );
    },
    fetch: async (_http, externalId) => {
      calls.push(externalId);
      return structuredClone(entries.find((entry) => entry.externalId === externalId)!);
    },
  };
  return { value, calls };
}

const images = {
  downloadArtwork: async (provider: string, _hosts: string[], url: string) => ({
    localPath: `${provider}/${Buffer.from(url.split('/').pop()!).toString('hex').padEnd(32, '0').slice(0, 32)}.jpg`,
    bytes: 1,
  }),
  downloadPreview: async () => null,
} as unknown as MetadataImageStore;

function engine(prisma: PrismaClient, list: ProviderAdapter[]) {
  const adapters = Object.fromEntries(
    (['anilist', 'jikan', 'kitsu', 'wikidata'] as const).map((id) => [
      id,
      list.find((a) => a.id === id) ?? adapter(id, []).value,
    ]),
  ) as Record<EngineProviderId, ProviderAdapter>;
  return new MetadataEngine({ prisma, cacheDir: '.', adapters, imageStore: images });
}

const base = {
  id: 'item-1',
  libraryId: 'lib-1',
  title: 'Obra Sintética',
  originalTitle: null,
  sortTitle: 'obra sintetica',
  year: 2001,
  overview: null,
  contentRating: null,
  runtimeMinutes: null,
  studios: [],
  countries: [],
  lockedFields: [],
  movie: null,
  versions: [],
};

const link = (relation: 'PREQUEL' | 'SEQUEL', externalId: string) => ({
  relation,
  externalId,
  format: 'TV',
  title: 'Continuação',
  startDate: '2003-04-01',
  episodesCount: 2,
});

function anime() {
  const localEpisode = (id: string, number: number) => ({
    id,
    number,
    absoluteNumber: null,
    title: null,
    originalTitle: null,
    overview: null,
    airDate: null,
    runtimeMinutes: null,
    filler: null,
    recap: null,
    special: null,
    rating: null,
    ratingSource: null,
    versions: [],
  });
  const data = database({
    ...base,
    type: 'SERIES',
    library: { type: 'ANIME' },
    series: {
      status: null,
      firstAirDate: null,
      seasons: [
        { id: 's1', number: 1, title: null, overview: null, episodes: [localEpisode('e1', 1), localEpisode('e2', 2)] },
        { id: 's2', number: 2, title: null, overview: null, episodes: [localEpisode('e3', 1)] },
      ],
    },
  });
  const season = (title: string) => [
    {
      number: 1,
      title: null,
      overview: null,
      imageUrl: null,
      episodes: [
        episode(1, { title: `${title} 1`, imageUrl: `https://img.example/${title}.jpg` }),
        episode(2, { title: `${title} 2` }),
      ],
    },
  ];
  const anilist = adapter('anilist', [
    work('anilist', '1', { seasons: season('Primeira'), relations: [link('SEQUEL', '2')] }),
    work('anilist', '2', {
      startDate: '2003-04-01',
      titles: { preferred: 'Obra Sintética 2', romaji: null, english: null, native: null, synonyms: [] },
      seasons: season('Segunda'),
      relations: [{ ...link('PREQUEL', '1'), startDate: '2001-04-01' }],
    }),
  ]);
  const kitsu = adapter('kitsu', [
    work('kitsu', '9', {
      seasons: [{ number: 1, title: null, overview: null, imageUrl: null, episodes: [episode(1, { overview: 'Sinopse' })] }],
    }),
  ]);
  return { ...data, anilist, kitsu, engine: engine(data.prisma, [anilist.value, kitsu.value]) };
}

const payload = (rows: Row[], provider: string) =>
  rows.find((row) => row.provider === provider)!.payload as Record<string, never>;

describe('identificação', () => {
  it('filme automático pelo Wikidata só completa o que está vazio e é idempotente', async () => {
    const { db, prisma } = database({ ...base, type: 'MOVIE', library: { type: 'MOVIE' }, series: null });
    const wikidata = adapter('wikidata', [work('wikidata', 'Q1', { format: 'FILM', kind: 'movie' })]);
    const core = engine(prisma, [wikidata.value]);
    await expect(core.identify('item-1', { auto: true })).resolves.toEqual({ outcome: 'matched', provider: 'wikidata' });
    expect(db.item).toMatchObject({ title: 'Obra Sintética', overview: 'Resumo de wikidata', studios: ['Estúdio Sintético'] });
    expect(db.fields.map((f) => f.field).sort()).toEqual(['genres', 'overview', 'releaseDate', 'runtimeMinutes', 'studios']);
    expect(db.fields.find((f) => f.field === 'overview')).toMatchObject({ source: 'wikidata', originalValue: null });
    expect(db.artwork).toMatchObject([{ type: 'POSTER', mediaItemId: 'item-1' }]);
    expect(db.history).toHaveLength(1);
    await expect(core.identify('item-1', { auto: true })).resolves.toEqual({ outcome: 'skipped' });
    await expect(core.getState('item-1')).resolves.toMatchObject({
      status: 'MATCHED',
      primary: 'wikidata',
      externalId: 'Q1',
      attribution: [{ provider: 'wikidata' }],
    });
  });

  it('sem consentimento, automático não faz nada e manual recusa', async () => {
    const { prisma } = database({ ...base, type: 'MOVIE', library: { type: 'MOVIE' }, series: null }, {});
    const wikidata = adapter('wikidata', [work('wikidata', 'Q1')]);
    const core = engine(prisma, [wikidata.value]);
    await expect(core.identify('item-1', { auto: true })).resolves.toEqual({ outcome: 'skipped' });
    await expect(core.identify('item-1')).rejects.toMatchObject({ code: 'METADATA_CONSENT_REQUIRED', status: 409 });
    await expect(core.search('item-1', {})).rejects.toMatchObject({ code: 'METADATA_CONSENT_REQUIRED' });
    expect(wikidata.calls).toEqual([]);
  });

  it('sem correspondência grava sugestões sem tocar no catálogo', async () => {
    const { db, prisma } = database({ ...base, type: 'MOVIE', library: { type: 'MOVIE' }, series: null });
    const wikidata = adapter('wikidata', [work('wikidata', 'Q1'), work('wikidata', 'Q2')], ['Q1', 'Q2']);
    await expect(engine(prisma, [wikidata.value]).identify('item-1', { auto: true })).resolves.toMatchObject({
      outcome: 'ambiguous',
    });
    expect(payload(db.rows, 'wikidata')).toMatchObject({ status: 'AMBIGUOUS', candidates: [{}, {}] });
    expect(db.fields).toEqual([]);
    expect(db.history).toEqual([]);
  });

  it('não aceita provedor de anime em filme', async () => {
    const { prisma } = database({ ...base, type: 'MOVIE', library: { type: 'MOVIE' }, series: null });
    await expect(engine(prisma, []).identify('item-1', { provider: 'kitsu' })).rejects.toMatchObject({
      code: 'METADATA_PROVIDER_UNSUPPORTED',
    });
  });

  it('anime agrupa as obras em temporadas, completa com o suporte e desfaz', async () => {
    const { db, engine: core, seasons } = anime();
    await expect(core.identify('item-1', { auto: true })).resolves.toEqual({ outcome: 'matched', provider: 'anilist' });
    const [first, second] = seasons();
    expect(first!.episodes[0]).toMatchObject({ title: 'Primeira 1', overview: 'Sinopse', absoluteNumber: 1 });
    expect(second!.episodes[0]).toMatchObject({ title: 'Segunda 1', overview: null, absoluteNumber: 3 });
    expect(payload(db.rows, 'anilist')).toMatchObject({
      role: 'primary',
      grouping: 'group',
      entries: [
        { externalId: '1', seasonNumber: 1, primary: true },
        { externalId: '2', seasonNumber: 2, primary: false },
      ],
      related: [{ relation: 'SEQUEL', url: 'https://anilist.co/anime/2' }],
    });
    expect(payload(db.rows, 'kitsu')).toMatchObject({ role: 'support', status: 'MATCHED' });
    expect(db.artwork.filter((a) => a.type === 'THUMBNAIL')).toHaveLength(2);
    expect(db.artwork.filter((a) => a.seasonId)).toHaveLength(2);

    seasons()[0]!.episodes[1]!.title = 'Editado à mão';
    db.artwork.push({ id: 'video', type: 'THUMBNAIL', episodeId: 'e1', localPath: 'thumbnails/x.jpg' });
    await core.unlink('item-1');
    expect(seasons()[0]!.episodes[0]).toMatchObject({ title: null, overview: null, absoluteNumber: null });
    expect(seasons()[0]!.episodes[1]!.title).toBe('Editado à mão');
    expect(db.item).toMatchObject({ overview: null, studios: [] });
    expect(db.artwork.map((a) => a.id)).toEqual(['video']);
    expect(db.fields).toEqual([]);
    expect(db.rows).toHaveLength(1);
    expect(payload(db.rows, 'anilist')).toMatchObject({ status: 'UNLINKED', entries: [] });
    await expect(core.identify('item-1', { auto: true })).resolves.toEqual({ outcome: 'skipped' });
    await expect(core.refresh('item-1')).rejects.toMatchObject({ code: 'METADATA_NOT_LINKED' });
  });

  it('mudar para obras separadas refaz os episódios; atualizar só completa', async () => {
    const { db, engine: core, seasons } = anime();
    await core.identify('item-1', { auto: true });
    db.item.overview = 'Meu resumo';
    await expect(core.refresh('item-1')).resolves.toMatchObject({ outcome: 'matched' });
    expect(db.item.overview).toBe('Meu resumo');
    await core.setGrouping('item-1', 'separate');
    expect(seasons()[1]!.episodes[0]).toMatchObject({ title: 'Primeira 1', absoluteNumber: null });
    expect(payload(db.rows, 'anilist')).toMatchObject({ grouping: 'separate', manual: false });
  });

  it('obra já vinculada pelo motor antigo fica fora do automático, mas aceita escolha manual', async () => {
    const { db, prisma } = database({ ...base, type: 'MOVIE', library: { type: 'MOVIE' }, series: null });
    db.rows.push({ id: 'legado', provider: 'tmdb', externalId: 'movie:1', fetchedAt: new Date(), payload: { status: 'MATCHED' } });
    const wikidata = adapter('wikidata', [work('wikidata', 'Q1', { format: 'FILM' })]);
    const core = engine(prisma, [wikidata.value]);
    await expect(core.identify('item-1', { auto: true })).resolves.toEqual({ outcome: 'skipped' });
    expect(wikidata.calls).toEqual([]);
    await expect(core.identify('item-1', { provider: 'wikidata', externalId: 'Q1' })).resolves.toMatchObject({
      outcome: 'matched',
    });
  });

  it('trocar a obra à mão não sobrescreve episódios editados depois do motor', async () => {
    const { engine: core, seasons, db } = anime();
    await core.identify('item-1', { auto: true });
    const episodes = seasons()[0]!.episodes;
    Object.assign(episodes[0]!, { title: 'Meu título', overview: 'Minha sinopse' });
    Object.assign(episodes[1]!, { overview: 'Anotação minha' });
    // Outra obra como âncora: o que o motor tinha gravado sai, as edições ficam.
    await expect(core.identify('item-1', { provider: 'anilist', externalId: '2' })).resolves.toMatchObject({
      outcome: 'matched',
    });
    expect(seasons()[0]!.episodes[0]).toMatchObject({ title: 'Meu título', overview: 'Minha sinopse' });
    expect(seasons()[0]!.episodes[1]).toMatchObject({ overview: 'Anotação minha', title: 'Primeira 2' });
    // Sem preservar, a escolha manual substitui o texto, mas nunca o título digitado.
    db.settings = { consent: true, preserveManual: false };
    Object.assign(seasons()[0]!.episodes[0]!, { overview: 'Outra anotação' });
    await core.identify('item-1', { provider: 'anilist', externalId: '1' });
    expect(seasons()[0]!.episodes[0]).toMatchObject({ title: 'Meu título', overview: 'Sinopse' });
  });

  it('manual: valor editado só é trocado sem preservar; o que é do motor acompanha a nova obra', () => {
    const previous = { overview: { from: null, to: 'Do motor' } };
    const next = { overview: 'Novo', runtimeMinutes: 25, rating: 8 };
    const row = { overview: 'Do motor', runtimeMinutes: 40, rating: null };
    expect(mappedEpisodeFields(row, next, { manualLink: true, previous }).changes).toEqual({ overview: 'Novo', rating: 8 });
    expect(mappedEpisodeFields(row, next, { manualLink: true, previous, preserveManual: false }).changes).toEqual(next);
  });

  it('episódio que chega depois é preenchido no automático, sem trocar a obra', async () => {
    const { engine: core, seasons, anilist } = anime();
    await core.identify('item-1', { auto: true });
    await expect(core.identify('item-1', { auto: true })).resolves.toEqual({ outcome: 'skipped' });
    seasons()[1]!.episodes.push({ ...seasons()[1]!.episodes[0]!, id: 'e4', number: 2, title: null, absoluteNumber: null } as never);
    anilist.calls.length = 0;
    await expect(core.identify('item-1', { auto: true })).resolves.toMatchObject({ outcome: 'matched' });
    expect(anilist.calls).not.toContain('search');
    expect(seasons()[1]!.episodes[1]).toMatchObject({ title: 'Segunda 2', absoluteNumber: 4 });
  });

  it('restaura o histórico e protege o que voltou', async () => {
    const { db, prisma } = database({ ...base, type: 'MOVIE', library: { type: 'MOVIE' }, series: null });
    const wikidata = adapter('wikidata', [work('wikidata', 'Q1', { format: 'FILM' })]);
    const core = engine(prisma, [wikidata.value]);
    await core.identify('item-1', { provider: 'wikidata', externalId: 'Q1' });
    expect((await core.getHistory('item-1'))[0]).toMatchObject({ action: 'link', provider: 'wikidata' });
    await core.restoreHistory('item-1', db.history[0]!.id);
    expect(db.item.overview).toBeNull();
    expect(db.artwork).toEqual([]);
    expect(db.fields.find((f) => f.field === 'overview')).toMatchObject({ source: 'manual', value: null });
    await core.identify('item-1', { provider: 'wikidata', externalId: 'Q1' });
    expect(db.item.overview).toBeNull();
    await expect(core.restoreHistory('item-1', 'nada')).rejects.toMatchObject({ code: 'METADATA_HISTORY_NOT_FOUND' });
  });
});
