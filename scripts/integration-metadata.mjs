// Cenário do motor de metadados (AniList, Kitsu, Jikan, Wikidata/Wikipédia) contra um simulador em
// loopback. Nenhuma chamada aos serviços reais: TODAS as obras, pessoas e textos abaixo são
// SINTÉTICOS ("Cidade de Deus" é só o título público usado como caso de filme).
import { existsSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';

const ANILIST_IMAGES = 'https://s4.anilist.co/file/sintetico';
const THUMBS = 'https://img1.ak.crunchyroll.com/sintetico';
const KITSU_IMAGES = 'https://media.kitsu.app/sintetico';
const WIKIMEDIA = 'https://upload.wikimedia.org/sintetico';

// ---------------------------------------------------------------- AniList (dados sintéticos)

const fuzzy = (date) => {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
};

const node = (media) => ({
  id: media.id,
  type: 'ANIME',
  format: media.format,
  episodes: media.episodes,
  seasonYear: media.startDate.year,
  startDate: media.startDate,
  title: media.title,
  siteUrl: media.siteUrl,
});

function anime(id, title, date, episodes, extra = {}) {
  return {
    id,
    idMal: id,
    format: 'TV',
    episodes,
    duration: 24,
    status: 'FINISHED',
    season: 'SPRING',
    seasonYear: Number(date.slice(0, 4)),
    siteUrl: `https://anilist.co/anime/${id}`,
    startDate: fuzzy(date),
    endDate: null,
    title: { romaji: title, english: title, native: `${title} (原題)` },
    synonyms: [],
    description: `Sinopse sintética de <b>${title}</b>.`,
    averageScore: 81,
    meanScore: 80,
    popularity: 100,
    favourites: 10,
    genres: ['Action', 'Fantasy'],
    isAdult: false,
    source: 'ORIGINAL',
    trailer: null,
    coverImage: { extraLarge: `${ANILIST_IMAGES}/${id}.jpg`, large: `${ANILIST_IMAGES}/${id}.jpg` },
    bannerImage: `${ANILIST_IMAGES}/${id}-banner.jpg`,
    studios: { nodes: [{ id: 1, name: 'Estúdio Sintético', isAnimationStudio: true }] },
    nextAiringEpisode: null,
    streamingEpisodes: [],
    relations: { edges: [] },
    staff: { edges: [{ role: 'Director', node: { id: 501, name: { full: 'Direção Sintética' }, image: { large: `${ANILIST_IMAGES}/p501.jpg` } } }] },
    characters: {
      edges: [
        {
          node: { id: 601, name: { full: 'Herói Sintético' } },
          voiceActors: [{ id: 701, name: { full: 'Voz Sintética' }, image: { large: `${ANILIST_IMAGES}/p701.jpg` } }],
        },
      ],
    },
    ...extra,
  };
}

const stream = (number, name) => ({
  title: `Episode ${number} - ${name}`,
  thumbnail: `${THUMBS}/${name.toLowerCase().replace(/\W+/g, '-')}.jpg`,
  url: 'https://example.invalid/e',
  site: 'Sintético',
});

const titan1 = anime(9001, 'Titan Teste', '2013-04-07', 25, {
  // O episódio 4 não tem miniatura no AniList: quem cobre é o Kitsu.
  streamingEpisodes: [stream(1, 'Muralha'), stream(2, 'Aquele Dia'), stream(3, 'Treino')],
  nextAiringEpisode: { episode: 26, airingAt: 1_893_456_000 },
});
const titan2 = anime(9002, 'Titan Teste 2', '2017-04-01', 12, { streamingEpisodes: [stream(7, 'Ferro Sintetico')] });
const titan3 = anime(9003, 'Titan Teste 3', '2019-04-01', 10);
const titanMovie = anime(9050, 'Titan Teste O Filme', '2015-06-01', 1, { format: 'MOVIE' });
const relation = (relationType, media) => ({ relationType, node: node(media) });
titan1.relations.edges = [relation('SEQUEL', titan2), relation('SIDE_STORY', titanMovie)];
titan2.relations.edges = [relation('PREQUEL', titan1), relation('SEQUEL', titan3)];
titan3.relations.edges = [relation('PREQUEL', titan2)];

const ANILIST = [
  titan1,
  titan2,
  titan3,
  titanMovie,
  anime(9100, 'Remake Anime Teste', '2005-01-10', 12),
  anime(9101, 'Remake Anime Teste', '2016-01-10', 12),
  anime(9200, 'Limite Teste', '2012-04-01', 12),
  anime(9300, 'Falha Teste', '2014-04-01', 12),
];

// ---------------------------------------------------------------- Kitsu e Jikan (sintéticos)

const KITSU = [
  {
    id: '77',
    title: 'Titan Teste',
    startDate: '2013-04-07',
    episodes: [1, 2, 3, 4].map((number) => ({
      number,
      title: `Kitsu ${number}`,
      synopsis: `Sinopse Kitsu ${number}`,
      airdate: `2013-04-${String(number * 7).padStart(2, '0')}`,
    })),
  },
  { id: '93', title: 'Falha Teste', startDate: '2014-04-01', episodes: [] },
];

const JIKAN = [{ id: 9300, title: 'Falha Teste', from: '2014-04-01' }];

const kitsuAnime = (entry) => ({
  id: entry.id,
  type: 'anime',
  attributes: {
    slug: `sintetico-${entry.id}`,
    canonicalTitle: entry.title,
    titles: { en_jp: entry.title },
    synopsis: `Sinopse Kitsu de ${entry.title}`,
    startDate: entry.startDate,
    endDate: null,
    subtype: 'TV',
    status: 'finished',
    episodeCount: entry.episodes.length || 12,
    episodeLength: 24,
    averageRating: '80.00',
    userCount: 5,
    posterImage: { medium: `${KITSU_IMAGES}/${entry.id}-medium.jpg`, large: `${KITSU_IMAGES}/${entry.id}.jpg` },
    coverImage: null,
  },
});

const jikanAnime = (entry) => ({
  mal_id: entry.id,
  url: `https://myanimelist.net/anime/${entry.id}`,
  title: entry.title,
  title_english: entry.title,
  type: 'TV',
  episodes: 12,
  status: 'Finished Airing',
  aired: { from: `${entry.from}T00:00:00+00:00`, to: null },
  year: Number(entry.from.slice(0, 4)),
  duration: '24 min per ep',
  synopsis: `Sinopse Jikan de ${entry.title}`,
  images: { jpg: { large_image_url: `https://cdn.myanimelist.net/sintetico/${entry.id}.jpg` } },
  studios: [],
  producers: [],
  genres: [],
  relations: [],
});

// ---------------------------------------------------------------- Wikidata e Wikipédia (sintéticos)

const WORKS = [
  { qid: 'Q100', label: 'Cidade de Deus', type: 'isFilm', date: '2002-08-30', article: 'Cidade de Deus (filme)' },
  { qid: 'Q200', label: 'Remake Teste', type: 'isFilm', date: '2005-03-01' },
  { qid: 'Q201', label: 'Remake Teste', type: 'isFilm', date: '2016-03-01' },
  // Mesmo nome e ano: o filme não pode ser confundido com a série.
  { qid: 'Q300', label: 'Crônicas Sintéticas', type: 'isSeries', date: '2010-03-01', end: '2015-06-01', article: 'Crônicas Sintéticas (série)' },
  { qid: 'Q301', label: 'Crônicas Sintéticas', type: 'isFilm', date: '2010-05-01' },
];

const ENTITIES = [
  ['P136', 'Q501', 'Drama'],
  ['P495', 'Q502', 'Brasil'],
  ['P57', 'Q503', 'Direção Wikidata Sintética'],
  ['P161', 'Q504', 'Elenco Wikidata Sintético'],
  ['P272', 'Q505', 'Estúdio Wikidata Sintético'],
];

const binding = (qid, p, v, x = '', e = '') => ({
  item: { type: 'uri', value: `http://www.wikidata.org/entity/${qid}` },
  p: { type: 'literal', value: p },
  v: { type: 'literal', value: v },
  x: { type: 'literal', value: x },
  e: { type: 'uri', value: e && `http://www.wikidata.org/entity/${e}` },
  n: { type: 'literal', value: '10' },
});

function bindings(query) {
  const ids = [...new Set([...query.matchAll(/wd:(Q\d+)/g)].map((match) => match[1]))];
  const detail = query.includes('schema:about');
  return WORKS.filter((work) => ids.includes(work.qid)).flatMap((work) => {
    const date = (p, value) => binding(work.qid, p, `${value}T00:00:00Z`, '11');
    const rows = [
      binding(work.qid, work.type, ''),
      binding(work.qid, 'label', work.label, 'pt-br'),
      date(work.type === 'isSeries' ? 'P580' : 'P577', work.date),
    ];
    if (!detail) return rows;
    if (work.end) rows.push(date('P582', work.end));
    rows.push(binding(work.qid, 'P2047', '130', 'http://www.wikidata.org/entity/Q7727'));
    for (const [property, id, name] of ENTITIES) rows.push(binding(work.qid, property, name, 'pt-br', id));
    if (work.article) rows.push(binding(work.qid, 'wiki', work.article, 'pt'));
    return rows;
  });
}

const fold = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

// ---------------------------------------------------------------- servidor

const PROVIDER_OF = [
  ['/kitsu-images/', 'kitsu'],
  ['/api/edge/', 'kitsu'],
  ['/v4/', 'jikan'],
  ['/w/', 'wikidata'],
  ['/sparql', 'wikidata'],
  ['/api/rest_v1/', 'wikidata'],
];

/** As imagens mantêm o caminho do original; o host se perde na troca de origem. */
const providerOfPath = (path, method) => {
  if (method === 'POST' && path === '/') return 'anilist';
  const known = PROVIDER_OF.find(([prefix]) => path.startsWith(prefix));
  return known?.[1] ?? null;
};

export async function startFakeMetadataServers({ jpeg, png }) {
  const log = [];
  let failures = {};
  /**
   * `fail`: por provedor, 'down' (503 sempre), '429', '503' ou número (tantos 429, depois normal).
   * `reset` limpa as falhas anteriores.
   */
  const control = ({ fail = {}, reset = false } = {}) => {
    if (reset) failures = {};
    for (const [provider, value] of Object.entries(fail)) {
      failures[provider] =
        typeof value === 'number' ? { status: 429, left: value } : { status: value === '429' ? 429 : 503, left: Infinity };
    }
  };

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('utf8');
    const path = decodeURIComponent(url.pathname);
    const send = (status, value, headers = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(JSON.stringify(value));
    };
    if (path === '/__control' && request.method === 'POST') {
      control(JSON.parse(body || '{}'));
      return send(200, {});
    }

    const provider = providerOfPath(path, request.method);
    const entry = { method: request.method, path, query: [...url.searchParams], body, headers: request.headers, provider };
    log.push(entry);
    const failure = provider && failures[provider];
    if (failure?.left > 0) {
      failure.left -= 1;
      entry.status = failure.status;
      return send(failure.status, {}, failure.status === 429 ? { 'retry-after': '1' } : {});
    }
    entry.status = 200;

    if (provider === 'anilist') {
      const { query, variables } = JSON.parse(body);
      const limits = { 'x-ratelimit-limit': '30', 'x-ratelimit-remaining': '29' };
      if (/Media\(id:/.test(query)) {
        const media = ANILIST.find((item) => item.id === variables.id);
        return media ? send(200, { data: { Media: media } }, limits) : send(404, { errors: [] });
      }
      const wanted = fold(String(variables.search));
      const found = ANILIST.filter((item) => fold(item.title.romaji).includes(wanted));
      return send(200, { data: { Page: { media: found } } }, limits);
    }
    if (path === '/api/edge/anime') {
      const wanted = fold(url.searchParams.get('filter[text]') ?? '');
      return send(200, { data: KITSU.filter((item) => fold(item.title).includes(wanted)).map(kitsuAnime), links: {} });
    }
    const kitsu = /^\/api\/edge\/anime\/(\d+)(\/episodes|\/mappings)?$/.exec(path);
    if (kitsu) {
      const found = KITSU.find((item) => item.id === kitsu[1]);
      if (!found) return send(404, { errors: [] });
      if (kitsu[2] === '/mappings') return send(200, { data: [], links: {} });
      if (!kitsu[2]) return send(200, { data: kitsuAnime(found), included: [] });
      const offset = Number(url.searchParams.get('page[offset]') ?? 0);
      const data = found.episodes.slice(offset, offset + 20).map((episode) => ({
        id: `${found.id}-${episode.number}`,
        type: 'episodes',
        attributes: {
          number: episode.number,
          canonicalTitle: episode.title,
          titles: {},
          synopsis: episode.synopsis,
          airdate: episode.airdate,
          length: 24,
          thumbnail: { original: `${KITSU_IMAGES}/episodio-${episode.number}.jpg` },
        },
      }));
      return send(200, { data, links: {} });
    }
    if (path === '/v4/anime') {
      const wanted = fold(url.searchParams.get('q') ?? '');
      return send(200, { data: JIKAN.filter((item) => fold(item.title).includes(wanted)).map(jikanAnime) });
    }
    const jikan = /^\/v4\/anime\/(\d+)\/(full|episodes)$/.exec(path);
    if (jikan) {
      const found = JIKAN.find((item) => item.id === Number(jikan[1]));
      if (!found) return send(404, {});
      if (jikan[2] === 'full') return send(200, { data: jikanAnime(found) });
      return send(200, { data: [{ mal_id: 1, title: 'Jikan 1', filler: false }], pagination: { has_next_page: false } });
    }
    if (path === '/w/api.php') {
      const wanted = fold(url.searchParams.get('search') ?? '');
      const search = WORKS.filter((work) => fold(work.label) === wanted).map((work) => ({
        id: work.qid,
        label: work.label,
        description: `Obra sintética (${work.date.slice(0, 4)})`,
      }));
      return send(200, { search });
    }
    if (path === '/sparql') {
      const query = new URLSearchParams(body).get('query') ?? '';
      return send(200, { head: { vars: [] }, results: { bindings: bindings(query) } }, { 'content-type': 'application/sparql-results+json' });
    }
    const summary = /^\/api\/rest_v1\/page\/summary\/(.+)$/.exec(path);
    if (summary) {
      const title = summary[1].replaceAll('_', ' ');
      const work = WORKS.find((item) => item.article === title);
      if (!work) return send(404, {});
      return send(200, {
        type: 'standard',
        extract: `Resumo sintético de ${work.label}.`,
        originalimage: { source: `${WIKIMEDIA}/${work.qid}-cartaz.jpg`, width: 32, height: 48 },
        content_urls: { desktop: { page: `https://pt.wikipedia.org/wiki/${encodeURIComponent(title)}` } },
      });
    }
    const image = /^\/(?:file\/)?sintetico\/[\w.-]+\.(jpg|png)$/.exec(path);
    if (image && request.method === 'GET') {
      response.writeHead(200, { 'content-type': image[1] === 'png' ? 'image/png' : 'image/jpeg' });
      // Cada caminho devolve bytes diferentes e reconhecíveis.
      return response.end(Buffer.concat([image[1] === 'png' ? png : jpeg, Buffer.from(path)]));
    }
    entry.status = 404;
    return send(404, {});
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    log,
    control,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

// ---------------------------------------------------------------- cenário

export async function metadataScenario(t) {
  const { call, check, until, db, idle, settled, sendWhole, libs, cookies, makeVideo, restartApi, metadata: fake } = t;
  const { admin } = cookies;
  const request = (method, path, body) => call(method, path, { cookie: admin, body });
  const detail = async (id) => (await request('GET', `/api/media/${id}`)).body;
  const jobs = async () => (await request('GET', '/api/admin/jobs?type=METADATA&limit=100')).body.items;
  const jobDone = (id, timeout = 180_000) =>
    until(
      `job ${id}`,
      async () => {
        const job = (await jobs()).find((entry) => entry.id === id);
        return ['COMPLETED', 'FAILED'].includes(job?.status) ? job : null;
      },
      timeout,
    );
  const run = async (method, path, body, timeout) => {
    const response = await request(method, path, body);
    if (response.status !== 202) throw new Error(`${path}: ${response.status} ${JSON.stringify(response.body)}`);
    const job = await jobDone(response.body.jobId, timeout);
    await idle();
    return job;
  };
  const identify = (id, provider, externalId, extra = {}) =>
    run('POST', `/api/media/${id}/metadata/identify`, { provider, externalId, ...extra });
  const stateOf = (id, status) =>
    until(
      `motor ${status}`,
      async () => {
        const body = await detail(id);
        return body.engine?.status === status ? body : null;
      },
      180_000,
    );
  const upload = async (name, library) => {
    const state = await settled(await sendWhole(makeVideo(name), { filename: name, libraryId: library.id, mode: 'auto' }));
    await idle();
    if (!state.processing?.mediaItemId) throw new Error(`upload ${name}: ${JSON.stringify(state)}`);
    return state.processing.mediaItemId;
  };
  const content = (url) => call('GET', url, { cookie: admin });
  /** A arte é um JPEG do simulador vindo daquele caminho. */
  const served = async (url, marker) => {
    if (!url) return false;
    const res = await content(url);
    return res.status === 200 && res.headers.get('content-type') === 'image/jpeg' && res.buffer[0] === 0xff && res.buffer.includes(marker);
  };
  const dashboard = async () => (await request('GET', '/api/admin/metadata')).body;
  const episodesOf = (body) => body.series.seasons.flatMap((season) => season.episodes);
  const episodeAt = (body, absolute) => episodesOf(body).find((episode) => episode.absoluteNumber === absolute);
  const auditOf = (action) => db.auditLog.count({ where: { action } });

  await restartApi();
  await idle();

  // ---------- 1. antes do consentimento ----------
  let r = await request('GET', '/api/admin/metadata');
  check('motor: começa sem consentimento e sem saúde registrada', r.status === 200 && r.body.settings.consent === false && r.body.providers.length === 4 && r.body.providers.every((p) => ['unknown', 'disabled'].includes(p.state)), r.body);
  const anyItem = (await db.mediaItem.findFirstOrThrow({ where: { type: 'MOVIE' }, orderBy: { createdAt: 'asc' } })).id;
  const refused = [
    await request('GET', `/api/media/${anyItem}/metadata/search`),
    await request('POST', `/api/media/${anyItem}/metadata/identify`, { provider: 'wikidata', externalId: 'Q100' }),
    await request('POST', '/api/admin/metadata/test'),
    await request('POST', '/api/admin/metadata/reprocess', {}),
  ];
  check('motor: busca, identificar, testar e lote dão 409 sem consentimento', refused.every((res) => res.status === 409 && res.body.error.code === 'METADATA_CONSENT_REQUIRED'), refused.map((res) => [res.status, res.body]));
  check('motor: nada foi aos provedores sem consentimento', fake.log.length === 0, fake.log.map((q) => q.path));

  // ---------- 2. consentimento e teste ----------
  r = await request('PATCH', '/api/admin/metadata', { consent: true, autoIdentify: true });
  check('motor: consentimento e automático refletem no painel', r.status === 200 && r.body.settings.consent && r.body.settings.autoIdentify && r.body.settings.ready && !!r.body.settings.consentedAt, r.body);
  r = await request('POST', '/api/admin/metadata/test');
  check('motor: os quatro provedores respondem ao teste', r.status === 200 && r.body.ok === true && ['anilist', 'jikan', 'kitsu', 'wikidata'].every((id) => r.body.providers[id] === true), r.body);
  check('motor: alteração de configuração é auditada', (await auditOf('metadata.settings_updated')) >= 1);

  // ---------- 3. filme pelo Wikidata ----------
  const movieId = await upload('Cidade de Deus (2002).mkv', libs.Filmes);
  let movie = await stateOf(movieId, 'MATCHED');
  await idle();
  movie = await detail(movieId);
  check('motor: filme identificado sozinho pelo Wikidata', movie.engine.primary === 'wikidata' && movie.engine.externalId === 'Q100' && movie.title === 'Cidade de Deus' && movie.year === 2002 && movie.overview === 'Resumo sintético de Cidade de Deus.', movie);
  // A duração medida no próprio arquivo já estava preenchida: o automático não a troca pelos 130 min.
  const measured = movie.runtimeMinutes;
  check('motor: gêneros, países e estúdios do filme, sem trocar a duração medida', movie.genres.includes('Drama') && movie.engine.countries.includes('Brasil') && movie.engine.studios.includes('Estúdio Wikidata Sintético') && measured !== 130 && !movie.engine.fields.some((f) => f.field === 'runtimeMinutes'), [movie.genres, movie.engine.countries, movie.engine.studios, measured]);
  check('motor: campos com origem wikidata e crédito exibível', movie.engine.fields.some((f) => f.field === 'overview' && f.source === 'wikidata') && movie.engine.attribution.some((a) => a.provider === 'wikidata'), [movie.engine.fields, movie.engine.attribution]);
  check('motor: pôster baixado é servido por /api/artwork', movie.posterUrl?.startsWith('/api/artwork/') && (await served(movie.posterUrl, 'Q100-cartaz.jpg')), movie.posterUrl);
  r = await request('GET', `/api/media/${movieId}/metadata`);
  check('motor: histórico registra a identificação', r.status === 200 && r.body.history.length >= 1 && r.body.history[0].action === 'apply', r.body.history);

  // ---------- 4. anime em cadeia pelo AniList ----------
  const titanId = await upload('Titan Teste - 32.mkv', libs.Anime);
  await stateOf(titanId, 'MATCHED');
  await idle();
  let titan = await detail(titanId);
  check('motor: anime identificado em cadeia de três temporadas', titan.engine.primary === 'anilist' && titan.engine.grouping === 'group' && titan.engine.entries.map((e) => `${e.externalId}:${e.seasonNumber}`).join() === '9001:1,9002:2,9003:3', titan.engine);
  const far = episodeAt(titan, 32);
  check('motor: episódio 32 recebe o 7º da segunda temporada', far?.title === 'Ferro Sintetico' && far.absoluteNumber === 32 && (await served(far.stillUrl, 'ferro-sintetico.jpg')), far);
  check('motor: miniatura do provedor gravada na pasta dele', (await db.artwork.count({ where: { episodeId: far.id, type: 'THUMBNAIL', localPath: { startsWith: 'anilist/' } } })) === 1);

  // Episódios que chegam depois também são preenchidos, sem pedido manual.
  check('motor: novos episódios entram na mesma série', (await upload('Titan Teste - 02.mkv', libs.Anime)) === titanId && (await upload('Titan Teste - 04.mkv', libs.Anime)) === titanId);
  const filled = await until(
    'episódios novos preenchidos',
    async () => {
      const body = await detail(titanId);
      return episodeAt(body, 2)?.title && episodeAt(body, 4)?.overview ? body : null;
    },
    180_000,
  );
  await idle();
  titan = await detail(titanId);
  const second = episodeAt(titan, 2);
  const fourth = episodeAt(titan, 4);
  check('motor: episódio novo preenchido pelo primário e completado pelo suporte', second.title === 'Aquele Dia' && second.overview === 'Sinopse Kitsu 2' && second.airDate === '2013-04-14' && (await served(second.stillUrl, 'aquele-dia.jpg')), second);
  check('motor: sem miniatura no AniList, vale a do Kitsu', fourth.overview === 'Sinopse Kitsu 4' && (await served(fourth.stillUrl, 'episodio-4.jpg')), [filled.id, fourth]);
  check('motor: relacionados, estúdios e próximo episódio', titan.engine.related.some((x) => x.externalId === '9002' && x.relation === 'SEQUEL') && titan.engine.related.some((x) => x.externalId === '9050') && titan.engine.studios.includes('Estúdio Sintético') && titan.engine.nextEpisode?.number === 26, titan.engine);
  check('motor: crédito de AniList e Kitsu', ['anilist', 'kitsu'].every((id) => titan.engine.attribution.some((a) => a.provider === id)), titan.engine.attribution);
  check('motor: capa e banner do AniList', (await served(titan.posterUrl, '9001.jpg')) && (await served(titan.backdropUrl, '9001-banner.jpg')), [titan.posterUrl, titan.backdropUrl]);

  // ---------- 5. agrupar e separar ----------
  let job = await run('POST', `/api/media/${titanId}/metadata/grouping`, { grouping: 'separate' });
  titan = await detail(titanId);
  check('motor: separar deixa só a obra âncora', job.status === 'COMPLETED' && titan.engine.grouping === 'separate' && titan.engine.entries.map((e) => e.externalId).join() === '9001', [job, titan.engine.entries]);
  job = await run('POST', `/api/media/${titanId}/metadata/grouping`, { grouping: 'group' });
  titan = await detail(titanId);
  check('motor: reagrupar volta às três temporadas', job.status === 'COMPLETED' && titan.engine.grouping === 'group' && titan.engine.entries.length === 3 && episodeAt(titan, 32)?.title === 'Ferro Sintetico', [job, titan.engine.entries, episodeAt(titan, 32)]);

  // ---------- 6. série pelo Wikidata ----------
  const seriesId = await upload('Cronicas Sinteticas S01E02.mkv', libs['Séries']);
  const series = await stateOf(seriesId, 'MATCHED');
  check('motor: série identificada, sem confundir com o filme homônimo', series.engine.externalId === 'Q300' && series.overview === 'Resumo sintético de Crônicas Sintéticas.' && series.engine.fields.some((f) => f.field === 'status') && series.engine.fields.some((f) => f.field === 'firstAirDate'), series.engine);
  const seriesRow = await db.series.findUniqueOrThrow({ where: { mediaItemId: seriesId } });
  check('motor: situação e estreia da série gravadas', seriesRow.status === 'Ended' && seriesRow.firstAirDate?.toISOString().startsWith('2010-03-01'), seriesRow);

  // ---------- 7. ambíguo ----------
  const remakeId = await upload('Remake Teste.mkv', libs.Filmes);
  let remake = await stateOf(remakeId, 'AMBIGUOUS');
  check('motor: homônimos ficam ambíguos, sem alterar a obra', remake.engine.candidates.map((c) => c.externalId).sort().join() === 'Q200,Q201' && remake.year === null && remake.overview === null && remake.engine.fields.length === 0, remake.engine);
  job = await identify(remakeId, 'wikidata', 'Q201');
  remake = await detail(remakeId);
  check('motor: a escolha manual resolve o ambíguo', job.status === 'COMPLETED' && remake.engine.status === 'MATCHED' && remake.engine.manual === true && remake.year === 2016, [job, remake]);
  const animeRemakeId = await upload('Remake Anime Teste - 01.mkv', libs.Anime);
  const animeRemake = await stateOf(animeRemakeId, 'AMBIGUOUS');
  check('motor: anime homônimo também fica ambíguo', ['9100', '9101'].every((id) => animeRemake.engine.candidates.some((c) => c.externalId === id)) && animeRemake.overview === null, animeRemake.engine);

  // ---------- 8. 429 e troca de provedor ----------
  await request('PATCH', '/api/admin/metadata', { autoIdentify: false });
  const limitId = await upload('Limite Teste - 01.mkv', libs.Anime);
  let mark = fake.log.length;
  fake.control({ fail: { anilist: 2 } });
  job = await identify(limitId, 'anilist', '9200');
  const attempts = fake.log.slice(mark).filter((q) => q.provider === 'anilist' && q.method === 'POST' && q.path === '/');
  const limited = await detail(limitId);
  check('motor: 429 é repetido e conclui', job.status === 'COMPLETED' && limited.engine.status === 'MATCHED' && attempts.filter((q) => q.status === 429).length === 2 && attempts.length >= 3, [job, attempts.map((q) => q.status)]);
  fake.control({ reset: true });
  // Reiniciar zera o limitador de chamadas do processo, para as janelas não atrasarem o resto.
  await restartApi();
  await request('PATCH', '/api/admin/metadata', { autoIdentify: true });
  fake.control({ fail: { anilist: 'down' } });
  mark = fake.log.length;
  const failoverId = await upload('Falha Teste - 01.mkv', libs.Anime);
  const failover = await stateOf(failoverId, 'MATCHED');
  await idle();
  check('motor: AniList fora do ar, o automático segue para o próximo provedor', failover.engine.primary === 'jikan' && failover.overview === 'Sinopse Jikan de Falha Teste' && fake.log.slice(mark).some((q) => q.provider === 'anilist' && q.status === 503), failover.engine);
  const panel = await dashboard();
  const anilistHealth = panel.providers.find((p) => p.provider === 'anilist');
  check('motor: a falha do AniList aparece no painel', ['unavailable', 'degraded'].includes(anilistHealth.state) && !!anilistHealth.lastError && panel.errors.some((e) => e.provider === 'anilist') && !/https?:/.test(JSON.stringify(panel.errors)), [anilistHealth, panel.errors.slice(0, 3)]);
  fake.control({ reset: true });

  // ---------- 9. cache e funcionamento offline ----------
  const searchPath = `/api/media/${movieId}/metadata/search?provider=wikidata`;
  const before = await request('GET', searchPath);
  fake.control({ fail: { anilist: 'down', kitsu: 'down', jikan: 'down', wikidata: 'down' } });
  mark = fake.log.length;
  const offline = await request('GET', searchPath);
  check('motor: busca repetida sai do cache com os provedores fora', before.status === 200 && before.body.results.length === 1 && offline.status === 200 && JSON.stringify(offline.body.results) === JSON.stringify(before.body.results) && offline.body.failed.length === 0 && fake.log.length === mark, [before.body, offline.body, fake.log.slice(mark).map((q) => q.path)]);
  const snapshot = (body) => JSON.stringify([body.title, body.overview, body.genres, body.posterUrl, body.engine.status, body.engine.entries]);
  const online = snapshot(await detail(titanId));
  await restartApi();
  titan = await detail(titanId);
  check('motor: offline, o detalhe continua igual depois de reiniciar', snapshot(titan) === online && (await served(titan.posterUrl, '9001.jpg')), titan.engine);
  fake.control({ reset: true });

  // ---------- 10. desvincular ----------
  const linked = await detail(movieId);
  const thumbnails = () => db.artwork.count({ where: { mediaItemId: movieId, localPath: { startsWith: 'thumbnails/' } } });
  const generated = await thumbnails();
  r = await request('DELETE', `/api/media/${movieId}/metadata`);
  await idle();
  movie = await detail(movieId);
  check('motor: desvincular restaura os campos', r.status === 204 && movie.engine.status === 'UNLINKED' && movie.overview === null && movie.genres.length === 0 && movie.runtimeMinutes === measured && movie.engine.studios.length === 0 && movie.title === 'Cidade de Deus' && movie.year === 2002, [r.status, movie]);
  check('motor: artes do provedor somem, miniaturas ficam', (await content(linked.posterUrl)).status === 404 && generated > 0 && (await thumbnails()) >= generated && (await db.artwork.count({ where: { mediaItemId: movieId, localPath: { startsWith: 'wikidata/' } } })) === 0, [generated, movie.posterUrl]);
  job = await identify(movieId, 'wikidata', 'Q100');
  movie = await detail(movieId);
  check('motor: desvinculada aceita nova escolha manual', job.status === 'COMPLETED' && movie.engine.status === 'MATCHED' && movie.overview === 'Resumo sintético de Cidade de Deus.', [job, movie.engine]);

  // ---------- 11. restaurar histórico ----------
  r = await request('GET', `/api/media/${movieId}/metadata`);
  const entry = r.body.history[0];
  r = await request('POST', `/api/media/${movieId}/metadata/restore`, { historyId: entry.id });
  movie = await detail(movieId);
  check('motor: restaurar volta os valores anteriores como manuais', r.status === 200 && entry.action === 'link' && movie.overview === null && movie.genres.length === 0 && movie.engine.fields.some((f) => f.field === 'overview' && f.source === 'manual'), [r.status, entry, movie.engine.fields]);

  // ---------- 12. miniaturas ----------
  const target = episodeAt(await detail(titanId), 4);
  const thumbnailJobs = () => db.processingJob.count({ where: { type: 'THUMBNAIL' } });
  const previous = await thumbnailJobs();
  r = await request('POST', `/api/media/${titanId}/thumbnails/regenerate`, { episodeId: target.id });
  await idle();
  check('motor: regenerar miniatura do episódio cria o job', r.status === 200 && r.body.queued >= 1 && (await thumbnailJobs()) > previous, [r.body, previous]);

  // ---------- 13. remover imagem de provedor ----------
  const poster = (await detail(titanId)).posterUrl;
  r = await request('DELETE', `/api/media/${titanId}/metadata/images`, { kind: 'poster' });
  titan = await detail(titanId);
  const fallback = titan.posterUrl ? await content(titan.posterUrl) : null;
  check('motor: remover o pôster do provedor volta à arte local', r.status === 200 && r.body.removed === 1 && titan.posterUrl !== poster && (!fallback || (fallback.status === 200 && !fallback.buffer.includes('sintetico/'))), [r.body, poster, titan.posterUrl]);

  // ---------- 14. lote ----------
  await request('PATCH', '/api/admin/metadata', { autoIdentify: false });
  await restartApi();
  job = await run('POST', '/api/admin/metadata/reprocess', {}, 420_000);
  const counted = (result) => result.matched + result.ambiguous + result.notFound + result.skipped + result.failed;
  check('motor: lote conclui com total e contadores', job.status === 'COMPLETED' && job.targetId === 'bulk' && job.result.total > 0 && counted(job.result) === job.result.total && job.result.failed === 0, job);
  const linkedRequests = (from) =>
    fake.log.slice(from).filter((q) => /Cidade de Deus|Cronicas|Crônicas|Q100|Q300|Falha Teste|9300/.test(`${q.path} ${JSON.stringify(q.query)} ${q.body} ${decodeURIComponent(q.body.replaceAll('+', ' '))}`));
  mark = fake.log.length;
  const again = await run('POST', '/api/admin/metadata/reprocess', {}, 420_000);
  check('motor: segundo lote não reconsulta o que já está vinculado', again.status === 'COMPLETED' && again.result.total === job.result.total - job.result.matched && linkedRequests(mark).length === 0, [again.result, job.result, linkedRequests(mark).map((q) => q.path)]);
  await restartApi();
  mark = fake.log.length;
  job = await run('POST', '/api/admin/metadata/reprocess', { refresh: true }, 420_000);
  check('motor: lote com refresh atualiza as vinculadas', job.status === 'COMPLETED' && job.result.matched >= 4 && job.result.failed === 0 && linkedRequests(mark).length > 0, [job.result, linkedRequests(mark).length]);
  check('motor: lote é auditado', (await auditOf('metadata.reprocess')) === 3);

  // ---------- 15. fila da própria API e jobs ----------
  await t.stopWorker();
  job = await run('POST', `/api/media/${seriesId}/metadata/refresh`);
  check('motor: sem worker, a API processa o pedido', job.status === 'COMPLETED' && job.result.outcome === 'matched', job);
  t.startWorker();
  const list = (await jobs()).filter((entry) => ['wikidata', 'anilist', 'jikan', 'kitsu'].includes(entry.provider));
  check('motor: jobs mostram o provedor do motor', list.some((j) => j.provider === 'wikidata') && list.some((j) => j.provider === 'anilist') && job.provider !== 'tmdb' && job.provider !== 'tvmaze', (await jobs()).slice(0, 5));

  // ---------- privacidade ----------
  const sent = fake.log.map((q) => `${q.path} ${JSON.stringify(q.query)} ${q.body} ${decodeURIComponent(q.body.replaceAll('+', ' '))}`).join('\n');
  const ids = (await db.mediaItem.findMany({ select: { id: true } })).map((item) => item.id);
  // "/api/edge/anime/77" é rota do Kitsu: a pasta de mídia é procurada pelo nome dela.
  const leaked = /\.(mkv|mp4)|teste\.local|[\\/]media[\\/]|Temporada \d|nexora_session/i;
  check('motor: nem caminho, arquivo, e-mail ou id interno saem', !leaked.test(sent) && ids.every((id) => !sent.includes(id)), [sent.match(leaked)?.[0], ids.filter((id) => sent.includes(id))]);
  check('motor: nenhum cookie ou credencial vai aos provedores', fake.log.every((q) => !q.headers.cookie && !q.headers.authorization && /^Nexora\//.test(q.headers['user-agent'] ?? '')), fake.log.find((q) => q.headers.cookie || q.headers.authorization || !/^Nexora\//.test(q.headers['user-agent'] ?? ''))?.headers);
  check('motor: imagens ficam no cache do servidor', existsSync(join(t.cacheDir, 'anilist')) && existsSync(join(t.cacheDir, 'wikidata')));

  // Deixa o motor desligado para o restante do teste.
  await request('PATCH', '/api/admin/metadata', { consent: false });
  await idle();
}
