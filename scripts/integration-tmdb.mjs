// Cenário TMDB do teste de integração, contra um simulador em loopback. Nenhuma chamada ao TMDB real
// e nenhuma credencial real: os valores abaixo são sintéticos.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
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

function movieDetails(id, language, revision) {
  const english = language === 'en-US';
  return {
    id,
    title: id === 550 ? 'Filme Oficial Sintético' : 'Festa da Vila',
    original_title: id === 550 ? 'Filme Teste' : 'Aniversario da Vila',
    release_date: id === 550 ? '2025-03-04' : '1999-01-01',
    // Sem sinopse em português: precisa da reserva em inglês.
    overview: english ? 'Synthetic overview' : '',
    tagline: 'Frase sintética',
    poster_path: `/poster${id}${revision}.jpg`,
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
  // A mesma pessoa (e foto) do filme.
  aggregate_credits: {
    cast: [{ id: 1, name: 'Pessoa Um', roles: [{ character: 'Herói' }], order: 0, profile_path: '/person1.jpg' }],
  },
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
  // O cenário muda estes dois para simular uma indisponibilidade passageira e uma capa nova.
  const control = { broken: true, revision: '' };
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
    if (url.pathname === '/3/movie/500' && control.broken) return send(500, {});
    const match = /^\/3\/movie\/(\d+)$/.exec(url.pathname);
    if (match) return send(200, movieDetails(Number(match[1]), language, control.revision));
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
    control,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

const WRITER = `
const { CredentialStore } = require('./apps/api/dist/tmdb/credentials.js');
const [dir, credential, databaseUrl] = process.argv.slice(1);
(async () => {
  let sealed;
  const serverSetting = { upsert: async ({ create }) => { sealed = create.value; } };
  let real;
  if (databaseUrl) {
    const { PrismaClient } = require('@prisma/client');
    real = new PrismaClient({ datasourceUrl: databaseUrl });
    await real.$connect();
  }
  // Com banco, a trava é a real (nada é gravado nele); sem banco, só o sistema de arquivos protege.
  const transaction = real
    ? (run) => real.$transaction((tx) => run({ $executeRaw: tx.$executeRaw.bind(tx), serverSetting }), { maxWait: 30000, timeout: 30000 })
    : (run) => run({ $executeRaw: async () => 0, serverSetting });
  const store = new CredentialStore({ $transaction: transaction, serverSetting }, dir, null);
  process.stdout.write('pronto\\n');
  process.stdin.once('data', async () => {
    await store.save(credential);
    process.stdout.write(JSON.stringify(sealed));
    await real?.$disconnect();
    process.exit(0);
  });
})();
`;

/** Grava ao mesmo tempo a partir de vários processos e devolve quantos conseguem ler o que gravaram. */
async function keyRace(dir, databaseUrl) {
  const { CredentialStore } = createRequire(import.meta.url)('../apps/api/dist/tmdb/credentials.js');
  const writers = Array.from({ length: 6 }, (_, index) => {
    const credential = String(index + 1).repeat(32);
    const child = spawn(process.execPath, ['-e', WRITER, dir, credential, databaseUrl ?? ''], {
      cwd: join(import.meta.dirname, '..'),
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let output = '';
    const ready = new Promise((done, fail) => {
      child.stdout.on('data', (chunk) => {
        output += chunk;
        if (output.startsWith('pronto\n')) done();
      });
      child.once('exit', (code) => fail(new Error(`processo do cofre encerrou (${code})`)));
    });
    const finished = new Promise((done) => child.once('close', (code) => done({ code, credential, output })));
    return { child, ready, finished };
  });
  await Promise.all(writers.map((w) => w.ready));
  for (const w of writers) w.child.stdin.end('vai\n');
  let readable = 0;
  for (const { code, credential, output } of await Promise.all(writers.map((w) => w.finished))) {
    if (code !== 0) continue;
    const value = JSON.parse(output.slice('pronto\n'.length));
    const store = new CredentialStore({ serverSetting: { findUnique: async () => ({ value }) } }, dir, null);
    if ((await store.read()).value === credential) readable += 1;
  }
  return { readable, total: writers.length, files: readdirSync(dir) };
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

  // ---------- repetir um pedido que falhou ----------
  const retry = (id) => call('POST', `/api/admin/jobs/${id}/retry`, { cookie: admin });
  const link = async (tmdbId) => {
    const res = await call('PUT', `/api/media/${villageId}/tmdb`, { cookie: admin, body: { tmdbId, mediaType: 'movie' } });
    return jobDone(res.body.jobId);
  };
  fake.control.broken = false;
  r = await retry(broken.id);
  check('repetir o job que falhou: 202', r.status === 202, r.body);
  await jobDone(r.body.id);
  village = await detail(villageId);
  check('repetir aplica o vínculo pedido, não o anterior', village.tmdb.status === 'MATCHED' && village.tmdb.tmdbId === 500 && village.tmdb.manual && village.tmdb.error === null, village.tmdb);

  fake.control.broken = true;
  const outdated = await link(500);
  await link(771);
  fake.control.broken = false;
  r = await retry(outdated.id);
  check('repetir recusa quando houve outro vínculo depois', outdated.status === 'FAILED' && r.status === 409 && r.body.error.code === 'JOB_NOT_RETRYABLE' && (await detail(villageId)).tmdb.tmdbId === 771, [outdated.status, r.body]);

  // ---------- edições pessoais ----------
  await call('PATCH', `/api/media/${movieId}`, { cookie: admin, body: { overview: 'Minha sinopse' } });
  await call('PATCH', `/api/episodes/${first.id}`, { cookie: admin, body: { title: 'Meu título' } });
  const personOne = (entry) => entry.cast.find((c) => c.name === 'Pessoa Um').profileUrl;
  const urls = (entry) =>
    JSON.stringify([entry.posterUrl, entry.backdropUrl, personOne(entry), ...(entry.series?.seasons ?? []).flatMap((s) => [s.posterUrl, ...s.episodes.map((e) => e.stillUrl)])]);
  const movieBefore = await detail(movieId);
  const seriesBefore = await detail(seriesId);
  r = await call('POST', `/api/media/${movieId}/tmdb/refresh`, { cookie: admin });
  await jobDone(r.body.jobId);
  r = await call('POST', `/api/media/${seriesId}/tmdb/refresh`, { cookie: admin });
  await jobDone(r.body.jobId);
  series = await detail(seriesId);
  const movieAfter = await detail(movieId);
  check('mesmas imagens mantêm as URLs, inclusive a foto compartilhada', urls(movieAfter) === urls(movieBefore) && urls(series) === urls(seriesBefore) && personOne(series) === personOne(movieAfter), [urls(movieBefore), urls(movieAfter), urls(seriesBefore), urls(series)]);
  fake.control.revision = '-v2';
  r = await call('POST', `/api/media/${movieId}/tmdb/refresh`, { cookie: admin });
  await jobDone(r.body.jobId);
  fake.control.revision = '';
  const replaced = await detail(movieId);
  check('capa nova ganha URL nova; o resto não muda', replaced.posterUrl !== movieBefore.posterUrl && (await image(replaced.posterUrl))?.includes('poster550-v2.jpg') && replaced.backdropUrl === movieBefore.backdropUrl && personOne(replaced) === personOne(movieBefore), [movieBefore.posterUrl, replaced.posterUrl]);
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

  // ---------- repetir depois de desvincular ----------
  fake.control.broken = true;
  const abandoned = await link(500);
  await call('DELETE', `/api/media/${villageId}/tmdb`, { cookie: admin });
  fake.control.broken = false;
  r = await retry(abandoned.id);
  check('repetir não refaz o que foi desvinculado depois', abandoned.status === 'FAILED' && r.status === 409 && (await detail(villageId)).tmdb.status === 'UNLINKED', [abandoned.status, r.body]);

  // ---------- desvincular ----------
  r = await call('DELETE', `/api/media/${movieId}/tmdb`, { cookie: admin });
  await idle();
  const unlinked = await detail(movieId);
  check('desvincular restaura e mantém o que foi editado', r.status === 204 && unlinked.title === 'Filme Teste' && unlinked.originalTitle === before.originalTitle && unlinked.releaseDate === before.releaseDate && unlinked.tagline === before.tagline && unlinked.overview === 'Minha sinopse' && unlinked.genres.join() === before.genres.join() && unlinked.contentRating === before.contentRating && unlinked.cast.length === 0 && unlinked.rating === null && unlinked.tmdb.status === 'UNLINKED' && unlinked.tmdb.tmdbId === null, unlinked);
  check('volta a arte tirada do vídeo', (await db.artwork.count({ where: { mediaItemId: movieId, localPath: { startsWith: 'tmdb/' } } })) === 0 && !!(await image(unlinked.posterUrl)) && (await db.artwork.count({ where: { mediaItemId: movieId } })) === 2, unlinked.posterUrl);
  r = await tmdb('POST', '/reprocess', { refresh: true });
  await jobDone(r.body.jobId);
  check('lote não refaz o que foi desvinculado', (await detail(movieId)).tmdb.status === 'UNLINKED' && (await detail(movieId)).title === 'Filme Teste');

  // ---------- imagem do TMDB fora do cache, sem consentimento ----------
  await idle();
  await tmdb('PATCH', '', { consent: false });
  r = await retry(outdated.id);
  check('repetir exige consentimento', r.status === 409 && r.body.error.code === 'TMDB_NOT_READY', r.body);
  series = await detail(seriesId);
  const poster = series.posterUrl;
  const still = series.series.seasons[0].episodes[0].stillUrl;
  await db.artwork.deleteMany({ where: { mediaItemId: seriesId, localPath: { startsWith: 'thumbnails/' } } });
  for (const name of readdirSync(join(t.cacheDir, 'tmdb'))) rmSync(join(t.cacheDir, 'tmdb', name));
  check('sem arquivo e sem quadro local: 404', (await call('GET', poster, { cookie: admin })).status === 404);
  await call('POST', `/api/libraries/${libs['Séries'].id}/scan`, { cookie: admin });
  await idle();
  const frame = (res) => res.status === 200 && res.buffer[0] === 0xff && res.buffer[1] === 0xd8 && !res.buffer.includes('/t/p/') && res.headers.get('cache-control') === 'private, no-cache';
  const fallback = await call('GET', poster, { cookie: admin });
  check('escanear: a mesma URL serve o quadro local, sem cache imutável', frame(fallback), [fallback.status, fallback.headers.get('cache-control')]);
  check('miniatura de episódio também tem reserva', frame(await call('GET', still, { cookie: admin })));
  check('reserva exige sessão e acesso', (await call('GET', poster)).status === 401 && (await call('GET', poster, { cookie: guest })).status === 404);
  await tmdb('PATCH', '', { consent: true, autoEnrich: true });
  await restartApi();
  await until('imagem reposta', async () => (await image(poster))?.includes('postertv.jpg'));
  await idle();
  check('manutenção repõe a imagem na mesma URL', (await call('GET', poster, { cookie: admin })).headers.get('cache-control').includes('immutable'));

  // ---------- chave do cofre disputada por processos diferentes ----------
  const race = join(t.configDir, '..', 'cofre');
  for (const [label, databaseUrl, content] of [
    ['primeira gravação, só pelo sistema de arquivos', undefined, null],
    ['primeira gravação, com a trava do banco', t.databaseUrl, null],
    ['chave corrompida, com a trava do banco', t.databaseUrl, 'curta'],
  ]) {
    rmSync(race, { recursive: true, force: true });
    mkdirSync(race, { recursive: true });
    if (content) writeFileSync(join(race, 'tmdb.key'), content);
    const result = await keyRace(race, databaseUrl);
    check(`processos simultâneos (${label}) usam a mesma chave`, result.readable === result.total && result.files.join() === 'tmdb.key', result);
  }
  rmSync(race, { recursive: true, force: true });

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
