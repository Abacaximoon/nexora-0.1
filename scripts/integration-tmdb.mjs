// Cenário TMDB do teste de integração, contra um simulador em loopback. Nenhuma chamada ao TMDB real
// e nenhuma credencial real: os valores abaixo são sintéticos.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';

const part = (letter, length) => letter.repeat(length);
export const TOKEN = [part('a', 24), part('b', 40), part('c', 24)].join('.');
const OTHER_TOKEN = [part('d', 24), part('e', 40), part('f', 24)].join('.');
export const ENV_KEY = '0123456789abcdef'.repeat(2);

const movieResult = (id, title, original, date) => ({
  id,
  title,
  original_title: original,
  release_date: date,
  overview: 'Resultado sintético',
  poster_path: `/poster${id}.jpg`,
});

const MOVIES = {
  'filme teste': [movieResult(550, 'Filme Oficial Sintético', 'Filme Teste', '2025-03-04')],
  'aniversario da vila': [
    movieResult(771, 'Aniversario da Vila', 'Aniversario da Vila', '1999-01-01'),
    movieResult(772, 'Aniversario da Vila', 'Aniversario da Vila', '2005-01-01'),
  ],
};

function movieDetails(id, language) {
  const english = language === 'en-US';
  return {
    id,
    title: id === 550 ? 'Filme Oficial Sintético' : 'Festa da Vila',
    original_title: id === 550 ? 'Filme Teste' : 'Aniversario da Vila',
    release_date: id === 550 ? '2025-03-04' : '1999-01-01',
    // Sem sinopse em português: precisa da reserva em inglês.
    overview: english ? 'Synthetic overview' : '',
    tagline: 'Frase sintética',
    poster_path: `/poster${id}.jpg`,
    backdrop_path: `/back${id}.jpg`,
    genres: [{ name: 'Drama' }, { name: 'Ficção científica' }],
    vote_average: 7.43,
    vote_count: 120,
    credits: {
      cast: [
        { id: 2, name: 'Pessoa Dois', character: 'Coadjuvante', order: 1 },
        { id: 1, name: 'Pessoa Um', character: 'Protagonista', order: 0, profile_path: '/person1.jpg' },
      ],
      crew: [{ id: 3, name: 'Pessoa Três', job: 'Director' }],
    },
    release_dates: { results: [{ iso_3166_1: 'BR', release_dates: [{ certification: '14' }] }] },
  };
}

const TV = {
  id: 1396,
  name: 'Série Oficial Sintética',
  original_name: 'Serie Teste',
  first_air_date: '2020-01-05',
  overview: 'Sinopse da série',
  poster_path: '/postertv.jpg',
  backdrop_path: '/backtv.jpg',
  genres: [{ name: 'Drama' }],
  vote_average: 8,
  vote_count: 10,
  created_by: [{ id: 9, name: 'Criadora Sintética' }],
  aggregate_credits: { cast: [{ id: 1, name: 'Pessoa Um', roles: [{ character: 'Herói' }], order: 0 }] },
  content_ratings: { results: [{ iso_3166_1: 'BR', rating: '12' }] },
  seasons: [{ season_number: 1, poster_path: '/season1.jpg' }],
};

const season = (language) => ({
  name: 'Primeira Temporada',
  overview: 'Sinopse da temporada',
  poster_path: '/season1.jpg',
  episodes: [1, 2, 3].map((n) => ({
    episode_number: n,
    name: n === 2 && language !== 'en-US' ? 'Episódio 2' : ['Piloto', 'Second', 'Terceiro'][n - 1],
    overview: `Sinopse do episódio ${n}`,
    air_date: `2020-01-0${n}`,
    still_path: `/still${n}.jpg`,
  })),
});

/** A série original e o remake têm o mesmo nome: só o ano os separa. */
const HOMONYMS = [
  { id: 1005, name: 'Ben 10', original_name: 'Ben 10', first_air_date: '2005-12-27' },
  { id: 1016, name: 'Ben 10', original_name: 'Ben 10', first_air_date: '2016-10-01' },
];

export async function startFakeTmdb(jpeg) {
  const requests = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), headers: request.headers });
    const send = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (url.pathname.startsWith('/t/p/')) {
      response.writeHead(200, { 'content-type': 'image/jpeg' });
      // Cada caminho devolve bytes diferentes.
      return response.end(Buffer.concat([jpeg, Buffer.from(url.pathname)]));
    }
    if (request.headers.authorization !== `Bearer ${TOKEN}` && url.searchParams.get('api_key') !== ENV_KEY) {
      return send(401, { status_message: 'Invalid API key' });
    }
    const language = url.searchParams.get('language');
    const query = url.searchParams.get('query')?.toLowerCase();
    if (url.pathname === '/3/authentication') return send(200, { success: true });
    if (url.pathname === '/3/search/movie') return send(200, { results: MOVIES[query] ?? [], total_pages: 1 });
    if (url.pathname === '/3/search/tv' && query === 'ben 10') {
      const year = url.searchParams.get('first_air_date_year');
      return send(200, { results: HOMONYMS.filter((s) => !year || s.first_air_date.startsWith(year)), total_pages: 1 });
    }
    if (url.pathname === '/3/search/tv') {
      const found = query === 'serie teste' || query?.startsWith('série oficial');
      const result = { id: TV.id, name: TV.name, original_name: TV.original_name, first_air_date: TV.first_air_date };
      return send(200, { results: found ? [result] : [], total_pages: 1 });
    }
    if (url.pathname === '/3/movie/500') return send(500, {});
    const match = /^\/3\/movie\/(\d+)$/.exec(url.pathname);
    if (match) return send(200, movieDetails(Number(match[1]), language));
    if (url.pathname === '/3/tv/1396') return send(200, TV);
    if (url.pathname === '/3/tv/1396/season/1') return send(200, season(language));
    const homonym = HOMONYMS.find((s) => url.pathname.startsWith(`/3/tv/${s.id}`));
    if (homonym) {
      if (url.pathname.endsWith('/season/1')) return send(200, season(language));
      return send(200, { ...homonym, overview: `Sinopse de ${homonym.first_air_date.slice(0, 4)}`, genres: [] });
    }
    return send(404, {});
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

export async function tmdbScenario(t) {
  const { call, check, until, db, fake, libs, cookies, sendWhole, settled, idle, makeVideo, restartApi } = t;
  const { admin, user, guest } = cookies;
  const tmdb = (method = 'GET', path = '', body, cookie = admin) =>
    call(method, `/api/admin/tmdb${path}`, { cookie, body });
  const detail = async (id, cookie = admin) => (await call('GET', `/api/media/${id}`, { cookie })).body;
  const itemNamed = async (title) => (await db.mediaItem.findFirstOrThrow({ where: { title } })).id;
  const stateOf = (id, status) =>
    until(`estado ${status}`, async () => {
      const body = await detail(id);
      return body.tmdb.status === status ? body : null;
    });
  const image = async (url, cookie = admin) => {
    const res = await call('GET', url, { cookie });
    return res.status === 200 && res.buffer[0] === 0xff && res.buffer[1] === 0xd8 ? res.buffer.toString('latin1') : null;
  };
  const jobDone = (id) =>
    until(`job ${id}`, async () => {
      const jobs = await call('GET', '/api/admin/jobs?type=METADATA&limit=100', { cookie: admin });
      const job = jobs.body.items.find((entry) => entry.id === id);
      return ['COMPLETED', 'FAILED'].includes(job?.status) ? job : null;
    });

  await idle();
  const movieId = await itemNamed('Filme Teste');
  const seriesId = await itemNamed('Serie Teste');
  const villageId = await itemNamed('aniversario da vila');
  const before = await detail(movieId);
  // "User" passa a ver Filmes (sem poder editar); "Guest" continua sem acesso.
  const roles = (await call('GET', '/api/admin/roles', { cookie: admin })).body.filter((role) => ['Administrator', 'User'].includes(role.name));
  await call('PATCH', `/api/libraries/${libs.Filmes.id}`, { cookie: admin, body: { roleIds: roles.map((role) => role.id) } });

  // ---------- sem configuração nem consentimento, nada sai ----------
  let r = await tmdb();
  check('TMDB começa desligado', r.status === 200 && !r.body.configured && !r.body.consent && !r.body.ready && r.body.source === null && r.body.attribution.includes('TMDB'), r.body);
  check('nenhuma chamada ao TMDB sem configuração', fake.requests.length === 0, fake.requests.length);
  check('configurações do TMDB exigem settings.manage', (await tmdb('GET', '', undefined, user)).status === 403 && (await tmdb('PUT', '/credential', { credential: TOKEN }, user)).status === 403);
  check('detalhe antigo ganha campos vazios', before.tmdb.status === 'NONE' && before.tmdb.ready === false && before.rating === null && before.cast.length === 0, before.tmdb);
  const viewed = await detail(movieId, user);
  check('ready só para quem edita metadados', viewed.tmdb?.status === 'NONE' && !('ready' in viewed.tmdb), viewed.tmdb);
  r = await tmdb('POST', '/test');
  check('testar sem credencial: 409', r.status === 409 && r.body.error.code === 'TMDB_NOT_READY', r.body);
  r = await tmdb('PATCH', '', { autoEnrich: true });
  check('automático exige consentimento', r.status === 400 && r.body.error.code === 'TMDB_CONSENT_REQUIRED', r.body);
  r = await tmdb('PUT', '/credential', { credential: 'valor-invalido-123' });
  check('credencial em formato inválido: 400 sem repetir o valor', r.status === 400 && r.body.error.code === 'TMDB_CREDENTIAL_INVALID' && !JSON.stringify(r.body).includes('valor-invalido'), r.body);

  r = await tmdb('PUT', '/credential', { credential: TOKEN });
  check('credencial salva sem voltar na resposta', r.status === 200 && r.body.configured && r.body.source === 'panel' && r.body.credentialType === 'token' && !r.body.ready && !JSON.stringify(r.body).includes(TOKEN.slice(0, 20)), r.body);
  const sealed = JSON.stringify(await db.serverSetting.findMany());
  check('credencial cifrada no banco, chave fora dele', !sealed.includes(TOKEN.slice(0, 20)) && existsSync(join(t.configDir, 'tmdb.key')), sealed.slice(0, 200));
  r = await tmdb('POST', '/reprocess', {});
  check('reprocessar sem consentimento: 409', r.status === 409 && fake.requests.length === 0, r.body);

  r = await tmdb('PATCH', '', { consent: true });
  check('consentimento libera', r.status === 200 && r.body.ready && r.body.consentedAt && !r.body.autoEnrich, r.body);
  r = await tmdb('POST', '/test');
  check('teste de conexão', r.status === 200 && r.body.ok === true && fake.requests.at(-1).path === '/3/authentication', r.body);
  await tmdb('PUT', '/credential', { credential: OTHER_TOKEN });
  r = await tmdb('POST', '/test');
  const failed = (await tmdb()).body;
  check('rotação para credencial recusada é relatada', r.body.ok === false && /recusou/.test(failed.lastError) && !JSON.stringify([r.body, failed]).includes(OTHER_TOKEN.slice(0, 20)), [r.body, failed.lastError]);
  r = await tmdb('PUT', '/credential', { credential: TOKEN });
  check('nova rotação limpa o erro', r.body.lastError === null && (await tmdb('POST', '/test')).body.ok === true, r.body);

  // ---------- reprocessamento do acervo existente ----------
  fake.requests.length = 0;
  r = await tmdb('POST', '/reprocess', {});
  check('reprocessar: 202', r.status === 202 && r.body.jobId, r.body);
  const bulk = await jobDone(r.body.jobId);
  check('lote conclui com contagens', bulk.status === 'COMPLETED' && bulk.targetId === 'bulk' && bulk.result.matched === 2 && bulk.result.ambiguous === 1 && bulk.result.failed === 0, bulk);

  const movie = await detail(movieId);
  check('filme: título, original e dados', movie.title === 'Filme Oficial Sintético' && movie.originalTitle === 'Filme Teste' && movie.year === 2025 && movie.releaseDate === '2025-03-04' && movie.tagline === 'Frase sintética' && movie.runtimeMinutes === before.runtimeMinutes, movie);
  // Etapas anteriores editaram estes campos à mão: continuam travados.
  const personal = (entry) => JSON.stringify([entry.overview, entry.contentRating, entry.genres]);
  check('filme: o que foi editado à mão não muda', ['overview', 'contentRating', 'genres'].every((f) => before.lockedFields.includes(f)) && personal(movie) === personal(before), [before, movie]);
  check('filme: avaliação, elenco e direção', movie.rating.average === 7.4 && movie.rating.votes === 120 && movie.cast.map((c) => `${c.role}:${c.name}`).join() === 'ACTOR:Pessoa Um,ACTOR:Pessoa Dois,DIRECTOR:Pessoa Três' && movie.tmdb.status === 'MATCHED' && movie.tmdb.tmdbId === 550 && movie.tmdb.ready === true && !movie.tmdb.manual, [movie.rating, movie.cast, movie.tmdb]);
  check('capa, fundo e foto vêm do TMDB com sessão', (await image(movie.posterUrl))?.includes('/t/p/w500/poster550.jpg') && (await image(movie.backdropUrl))?.includes('/t/p/w1280/back550.jpg') && (await image(movie.cast[0].profileUrl))?.includes('/t/p/w185/person1.jpg') && (await call('GET', movie.posterUrl)).status === 401, [movie.posterUrl, movie.cast[0].profileUrl]);
  check('arte do TMDB respeita o acesso', (await call('GET', movie.posterUrl, { cookie: guest })).status === 404 && (await call('GET', movie.cast[0].profileUrl, { cookie: guest })).status === 404);
  const cards = (await call('GET', `/api/libraries/${libs.Filmes.id}/items?limit=50`, { cookie: admin })).body.items;
  check('cartão usa a capa do TMDB', cards.find((c) => c.id === movieId).posterUrl === movie.posterUrl);

  let series = await detail(seriesId);
  const [first, second] = series.series.seasons[0].episodes;
  check('série, temporada e episódios', series.title === 'Série Oficial Sintética' && series.contentRating === '12' && series.series.seasons[0].title === 'Primeira Temporada' && first.title === 'Piloto' && second.title === 'Second' && first.overview === 'Sinopse do episódio 1' && first.airDate === '2020-01-01' && series.cast.some((c) => c.role === 'WRITER'), series);
  check('imagens de temporada e episódios', (await image(series.series.seasons[0].posterUrl))?.includes('season1.jpg') && (await image(first.stillUrl))?.includes('/t/p/w300/still1.jpg'), [series.series.seasons[0].posterUrl, first.stillUrl]);
  check('ambíguo não é escolhido', (await detail(villageId)).tmdb.status === 'AMBIGUOUS' && (await detail(villageId)).title === 'aniversario da vila');

  // ---------- privacidade ----------
  const allowed = ['query', 'language', 'page', 'include_adult', 'primary_release_year', 'first_air_date_year', 'append_to_response'];
  const sent = JSON.stringify(fake.requests.map(({ path, query }) => [path, query]));
  check('só título, ano e identificadores saem', fake.requests.every((q) => Object.keys(q.query).every((k) => allowed.includes(k))) && !/\.(mp4|mkv)|nexora|teste\.local|Temporada|filmes\//i.test(sent), sent.slice(0, 600));
  check('gravação pessoal não é enviada', !/gravacao/i.test(sent), sent.slice(0, 600));
  check('credencial só no cabeçalho da API, nunca nas imagens', fake.requests.every((q) => q.path.startsWith('/t/p/') ? !q.headers.authorization : q.headers.authorization === `Bearer ${TOKEN}`));
  const settings = (await tmdb()).body;
  check('contagens do painel', settings.counts.matched === 2 && settings.counts.ambiguous === 1 && settings.counts.pending === 0 && settings.activeJob === null, settings.counts);

  // ---------- busca manual e permissões ----------
  const search = (id, query = '', cookie = admin) => call('GET', `/api/media/${id}/tmdb/search${query}`, { cookie });
  fake.requests.length = 0;
  r = await search(villageId, '?query=aniversario+da+vila');
  check('busca manual lista as opções', r.status === 200 && r.body.results.map((x) => x.tmdbId).join() === '771,772' && r.body.results[0].posterUrl === '/api/metadata/preview/poster771.jpg' && !fake.requests[0].query.primary_release_year, r.body);
  check('miniatura da busca autenticada', (await image(r.body.results[0].posterUrl))?.includes('/t/p/w185/poster771.jpg') && (await call('GET', r.body.results[0].posterUrl)).status === 401 && (await call('GET', r.body.results[0].posterUrl, { cookie: user })).status === 403);
  check('prévia recusa outro nome de arquivo', (await call('GET', '/api/metadata/preview/..%2Fx.jpg', { cookie: admin })).status === 404 && (await call('GET', '/api/metadata/preview/x.png', { cookie: admin })).status === 404);
  fake.requests.length = 0;
  await search(movieId);
  await search(movieId, '?ignoreYear=true');
  await search(movieId, '?query=Filme+Teste&year=2001&ignoreYear=true');
  // A busca padrão não acha o título em nenhum dos dois idiomas; as outras duas não filtram por ano.
  const years = fake.requests.map((q) => q.query.primary_release_year ?? '-').join();
  check('ano da obra por padrão; ignoreYear remove o filtro', years === '2025,2025,-,-,-', fake.requests.map((q) => q.query));
  check('busca e vínculo exigem edit_metadata', (await search(movieId, '', user)).status === 403 && (await call('PUT', `/api/media/${movieId}/tmdb`, { cookie: user, body: { tmdbId: 1, mediaType: 'movie' } })).status === 403);
  r = await call('PUT', `/api/media/${movieId}/tmdb`, { cookie: admin, body: { tmdbId: 1396, mediaType: 'tv' } });
  check('filme não aceita série', r.status === 400 && r.body.error.code === 'TMDB_TYPE_MISMATCH', r.body);

  r = await call('PUT', `/api/media/${villageId}/tmdb`, { cookie: admin, body: { tmdbId: 771, mediaType: 'movie' } });
  check('vínculo manual: 202', r.status === 202, r.body);
  let village = await stateOf(villageId, 'MATCHED');
  check('vínculo manual aplica título e ano', village.title === 'Festa da Vila' && village.year === 1999 && village.tmdb.manual, village);
  check('reserva em inglês, classificação e gêneros', village.overview === 'Synthetic overview' && village.contentRating === '14' && village.genres.join() === 'Drama,Ficção científica', village);

  r = await call('PUT', `/api/media/${villageId}/tmdb`, { cookie: admin, body: { tmdbId: 500, mediaType: 'movie' } });
  const broken = await jobDone(r.body.jobId);
  village = await detail(villageId);
  check('falha do TMDB mantém o vínculo anterior e explica', broken.status === 'FAILED' && village.tmdb.status === 'MATCHED' && village.tmdb.tmdbId === 771 && /TMDB/.test(village.tmdb.error) && village.title === 'Festa da Vila', [broken, village.tmdb]);

  // ---------- edições pessoais ----------
  await call('PATCH', `/api/media/${movieId}`, { cookie: admin, body: { overview: 'Minha sinopse' } });
  await call('PATCH', `/api/episodes/${first.id}`, { cookie: admin, body: { title: 'Meu título' } });
  r = await call('POST', `/api/media/${movieId}/tmdb/refresh`, { cookie: admin });
  await jobDone(r.body.jobId);
  r = await call('POST', `/api/media/${seriesId}/tmdb/refresh`, { cookie: admin });
  await jobDone(r.body.jobId);
  series = await detail(seriesId);
  check('atualizar não sobrescreve edições', (await detail(movieId)).overview === 'Minha sinopse' && series.series.seasons[0].episodes[0].title === 'Meu título' && series.series.seasons[0].episodes[1].title === 'Second', series.series.seasons[0].episodes);

  // ---------- mídia nova em obra renomeada (worker enfileira, API busca) ----------
  await tmdb('PATCH', '', { autoEnrich: true });
  const items = await db.mediaItem.count();
  const episodeName = 'Serie.Teste.S01E03.1080p.mkv';
  const episode = makeVideo(episodeName);
  let state = await settled(await sendWhole(episode, { filename: episodeName, libraryId: libs['Séries'].id, mode: 'auto' }));
  const third = await until('episódio novo com dados', async () =>
    (await detail(seriesId)).series.seasons[0].episodes.find((e) => e.number === 3 && e.title === 'Terceiro'),
  );
  check('episódio novo entra na série renomeada e é preenchido', state.status === 'COMPLETED' && state.processing.mediaItemId === seriesId && (await db.mediaItem.count()) === items && !!third.stillUrl, state);
  const version = makeVideo('Filme.Teste.2025.2160p.mp4');
  state = await settled(await sendWhole(version, { filename: 'Filme.Teste.2025.2160p.mp4', libraryId: libs.Filmes.id, mode: 'auto' }));
  check('nova versão entra no filme renomeado', state.processing?.mediaItemId === movieId && (await db.mediaItem.count()) === items, state);
  await idle();

  // ---------- série em "Não classificados": lote do acervo e correção manual ----------
  await tmdb('PATCH', '', { autoEnrich: false });
  const system = await db.library.findFirstOrThrow({ where: { isSystem: true } });
  const benName = 'Ben 10 (2005) S01E01.mkv';
  state = await settled(await sendWhole(makeVideo(benName), { filename: benName, mode: 'auto' }));
  const benId = state.processing?.mediaItemId;
  let ben = await detail(benId);
  check('envio sem destino vira série em Não classificados', ben.libraryId === system.id && ben.type === 'SERIES' && ben.title === 'Ben 10' && ben.year === 2005 && ben.tmdb.status === 'NONE', ben);
  fake.requests.length = 0;
  r = await tmdb('POST', '/reprocess', { libraryId: system.id });
  const unclassified = await jobDone(r.body.jobId);
  ben = await detail(benId);
  check('lote inclui a série da biblioteca de sistema', unclassified.status === 'COMPLETED' && unclassified.result.total === 1 && unclassified.result.matched === 1 && ben.tmdb.tmdbId === 1005 && ben.tmdb.mediaType === 'tv' && ben.overview === 'Sinopse de 2005' && ben.series.seasons[0].episodes[0].title === 'Piloto', [unclassified.result, ben]);
  check('busca do lote usa o ano', fake.requests.some((q) => q.path === '/3/search/tv' && q.query.query === 'Ben 10' && q.query.first_air_date_year === '2005'), fake.requests.map((q) => q.query));
  r = await search(benId, '?ignoreYear=true');
  check('correção manual lista a original e o remake', r.body.results.map((x) => `${x.tmdbId}:${x.year}`).join() === '1005:2005,1016:2016', r.body);
  for (const [tmdbId, year] of [[1016, 2016], [1005, 2005]]) {
    r = await call('PUT', `/api/media/${benId}/tmdb`, { cookie: admin, body: { tmdbId, mediaType: 'tv' } });
    await jobDone(r.body.jobId);
    ben = await detail(benId);
    check(`correção manual para a série de ${year}`, ben.tmdb.status === 'MATCHED' && ben.tmdb.tmdbId === tmdbId && ben.tmdb.manual && ben.year === year && ben.overview === `Sinopse de ${year}` && ben.libraryId === system.id, ben);
  }
  await tmdb('PATCH', '', { autoEnrich: true });

  // ---------- desvincular ----------
  r = await call('DELETE', `/api/media/${movieId}/tmdb`, { cookie: admin });
  await idle();
  const unlinked = await detail(movieId);
  check('desvincular restaura e mantém o que foi editado', r.status === 204 && unlinked.title === 'Filme Teste' && unlinked.originalTitle === before.originalTitle && unlinked.releaseDate === before.releaseDate && unlinked.tagline === before.tagline && unlinked.overview === 'Minha sinopse' && unlinked.genres.join() === before.genres.join() && unlinked.contentRating === before.contentRating && unlinked.cast.length === 0 && unlinked.rating === null && unlinked.tmdb.status === 'UNLINKED' && unlinked.tmdb.tmdbId === null, unlinked);
  check('volta a arte tirada do vídeo', (await db.artwork.count({ where: { mediaItemId: movieId, localPath: { startsWith: 'tmdb/' } } })) === 0 && !!(await image(unlinked.posterUrl)) && (await db.artwork.count({ where: { mediaItemId: movieId } })) === 2, unlinked.posterUrl);
  r = await tmdb('POST', '/reprocess', { refresh: true });
  await jobDone(r.body.jobId);
  check('lote não refaz o que foi desvinculado', (await detail(movieId)).tmdb.status === 'UNLINKED' && (await detail(movieId)).title === 'Filme Teste');

  // ---------- validade do cache (6 meses) ----------
  const age = (mediaItemId, days) =>
    db.externalMetadata.updateMany({ where: { mediaItemId }, data: { fetchedAt: new Date(Date.now() - days * 86_400_000) } });
  await idle();
  await age(seriesId, 160);
  const lost = readdirSync(join(t.cacheDir, 'tmdb'));
  for (const name of lost) rmSync(join(t.cacheDir, 'tmdb', name));
  await restartApi();
  await until('renovação', async () => {
    const row = await db.externalMetadata.findFirst({ where: { mediaItemId: seriesId } });
    return Date.now() - row.fetchedAt.getTime() < 3_600_000;
  });
  await idle();
  series = await detail(seriesId);
  check('manutenção renova antes de vencer e repõe imagens', !!(await image(series.posterUrl))?.includes('postertv.jpg') && readdirSync(join(t.cacheDir, 'tmdb')).length > 0, [lost.length, series.posterUrl]);
  await tmdb('PATCH', '', { consent: false });
  check('retirar o consentimento desliga o automático', (await tmdb()).body.autoEnrich === false);
  await age(seriesId, 200);
  fake.requests.length = 0;
  await restartApi();
  series = await stateOf(seriesId, 'NONE');
  check('sem consentimento, dados vencidos são apagados sem chamar o TMDB', series.title === 'Serie Teste' && series.cast.length === 0 && series.rating === null && series.series.seasons[0].episodes[0].title === 'Meu título' && series.series.seasons[0].episodes[1].title !== 'Second' && fake.requests.length === 0, [series.title, series.series.seasons[0].episodes, fake.requests.length]);

  // ---------- remoção e credencial do ambiente ----------
  r = await tmdb('DELETE', '/credential');
  check('remover credencial', r.status === 200 && !r.body.configured && (await db.serverSetting.count({ where: { key: 'tmdb.credential' } })) === 0, r.body);
  await restartApi({ NEXORA_TMDB_CREDENTIAL: ENV_KEY });
  r = await tmdb();
  check('credencial do ambiente', r.body.configured && r.body.source === 'env' && r.body.credentialType === 'key' && !JSON.stringify(r.body).includes(ENV_KEY), r.body);
  const replace = await tmdb('PUT', '/credential', { credential: TOKEN });
  const remove = await tmdb('DELETE', '/credential');
  check('painel não troca a do ambiente', replace.status === 409 && remove.body.error.code === 'TMDB_CREDENTIAL_FROM_ENV', [replace.body, remove.body]);
  await tmdb('PATCH', '', { consent: true });
  check('chave v3 autentica por parâmetro', (await tmdb('POST', '/test')).body.ok === true && fake.requests.at(-1).query.api_key === ENV_KEY);

  const audit = JSON.stringify(await db.auditLog.findMany());
  const jobs = JSON.stringify(await db.processingJob.findMany());
  const logs = t.logs();
  check('credenciais fora dos logs, auditoria e jobs', [TOKEN, OTHER_TOKEN, ENV_KEY].every((v) => ![logs, audit, jobs].some((s) => s.includes(v.slice(0, 20)))) && !logs.includes(readFileSync(join(t.configDir, 'tmdb.key'), 'utf8')));
  await tmdb('PATCH', '', { consent: false });
}
