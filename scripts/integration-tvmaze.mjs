// Cenário TVmaze do teste de integração, contra um simulador em loopback. Nenhuma chamada ao TVmaze
// real: séries, pessoas e textos abaixo são sintéticos (Ben 10 é só o título público do caso).
import { copyFileSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { TOKEN } from './integration-tmdb.mjs';

const IMAGES = 'https://static.tvmaze.com/uploads/images';
const image = (name, extension = 'jpg') => ({
  medium: `${IMAGES}/medium_portrait/1/${name}.${extension}`,
  original: `${IMAGES}/original_untouched/1/${name}.${extension}`,
});

const episode = (show, season, number, name, extension) => ({
  season,
  number,
  name,
  airdate: `2006-0${season}-0${number}`,
  summary: `<p>Sinopse <b>${season}x${number}</b> de ${show}</p>`,
  image: image(show * 100 + season * 10 + number, extension),
});

const show = (id, name, premiered, extra = {}) => ({
  id,
  name,
  premiered,
  type: 'Animation',
  url: `https://www.tvmaze.com/shows/${id}/sintetica`,
  language: 'English',
  genres: ['Action', 'Science-Fiction'],
  rating: { average: 8.1 },
  network: { name: 'Canal Sintético' },
  summary: `<p>Série de <b>${premiered.slice(0, 4)}</b><script>alert(1)</script> &amp; só texto</p>`,
  image: image(id),
  _embedded: {
    episodes: [
      episode(id, 1, 1, 'Piloto TVmaze', 'png'),
      episode(id, 1, 2, 'Episode 2'),
      episode(id, 1, 3, 'Terceiro TVmaze'),
      episode(id, 2, 1, 'Outra temporada'),
    ],
    seasons: [1, 2].map((number) => ({ number, name: '', image: image(id * 10 + number) })),
    cast: [
      { person: { id: 41, name: 'Voz Sintética', image: image(41) }, character: { name: 'Herói' } },
      { person: { id: 41, name: 'Voz Sintética', image: image(41) }, character: { name: 'Outro' } },
    ],
    crew: [{ type: 'Creator', person: { id: 42, name: 'Criadora Sintética' } }],
    images: [{ type: 'background', main: true, resolutions: { original: { url: image(id + 1).original } } }],
  },
  ...extra,
});

const SHOWS = [
  show(951, 'Ben 10', '2005-12-27'),
  show(22084, 'Ben 10', '2016-10-01'),
  show(777, 'Desenho Sintético', '2010-02-03'),
  show(778, 'Desenho Novo', '2012-02-03'),
  // As imagens desta série falham: vale o quadro tirado do próprio vídeo.
  show(888, 'Sem Capa Sintetica', '2011-02-03'),
];

export async function startFakeTvmaze(jpeg, png) {
  const requests = [];
  // Próximas respostas (API ou imagens) com erro.
  const control = { failures: [] };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    requests.push({ path: url.pathname, query: [...url.searchParams], headers: request.headers });
    const send = (status, body, headers = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(JSON.stringify(body));
    };
    const failure = control.failures.shift();
    if (failure) return send(failure, {}, { 'retry-after': '1' });
    if (url.pathname.startsWith('/uploads/images/')) {
      if (/\/888\d*\.(jpg|png)$/.test(url.pathname)) return send(404, {});
      const bytes = url.pathname.endsWith('.png') ? png : jpeg;
      response.writeHead(200, { 'content-type': url.pathname.endsWith('.png') ? 'image/png' : 'image/jpeg' });
      // Cada caminho devolve bytes diferentes.
      return response.end(Buffer.concat([bytes, Buffer.from(url.pathname)]));
    }
    if (url.pathname === '/search/shows') {
      const plain = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      const query = plain(url.searchParams.get('q') ?? '');
      const found = SHOWS.filter((entry) => plain(entry.name) === query);
      return send(200, found.map(({ _embedded, ...entry }) => ({ score: 1, show: entry })));
    }
    const match = /^\/shows\/(\d+)$/.exec(url.pathname);
    if (match?.[1] === '1') return send(200, { id: 1, name: 'Conexão' });
    const found = match && SHOWS.find((entry) => entry.id === Number(match[1]));
    return found ? send(200, found) : send(404, {});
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

export async function tvmazeScenario(t) {
  const { call, check, until, db, idle, settled, sendWhole, libs, cookies, makeVideo, restartApi, tvmaze: fake } = t;
  const { admin, user, guest } = cookies;
  const as = (cookie) => (method, path, body) => call(method, path, { cookie, body });
  const request = as(admin);
  const settings = (method = 'GET', path = '', body, cookie = admin) =>
    call(method, `/api/admin/tvmaze${path}`, { cookie, body });
  const tmdb = (method, path, body) => request(method, `/api/admin/tmdb${path}`, body);
  const detail = async (id) => (await request('GET', `/api/media/${id}`)).body;
  const jobDone = (id) =>
    until(`job ${id}`, async () => {
      const jobs = await request('GET', '/api/admin/jobs?type=METADATA&limit=100');
      const job = jobs.body.items.find((entry) => entry.id === id);
      return ['COMPLETED', 'FAILED'].includes(job?.status) ? job : null;
    });
  const run = async (method, path, body) => {
    const response = await request(method, path, body);
    if (response.status !== 202) throw new Error(`${path}: ${response.status} ${JSON.stringify(response.body)}`);
    const job = await jobDone(response.body.jobId);
    await idle();
    return job;
  };
  const reprocess = (body = {}) => run('POST', '/api/admin/tvmaze/reprocess', body);
  const linkTo = (id, tvmazeId) => run('PUT', `/api/media/${id}/tvmaze`, { tvmazeId });
  const content = async (url, cookie = admin) => {
    const res = await call('GET', url, { cookie });
    return res.status === 200 ? res : null;
  };
  const has = async (url, text) => (await content(url))?.buffer.includes(text) === true;
  const upload = async (name) => {
    const state = await settled(await sendWhole(makeVideo(name), { filename: name, mode: 'auto' }));
    await idle();
    return state.processing?.mediaItemId;
  };
  const stateOf = (id, status) =>
    until(`TVmaze ${status}`, async () => {
      const body = await detail(id);
      return body.tvmaze?.status === status ? body : null;
    });

  await restartApi();
  await idle();
  const system = await db.library.findFirstOrThrow({ where: { isSystem: true } });
  const benId = (await db.mediaItem.findFirstOrThrow({ where: { title: 'Ben 10' } })).id;
  const movieId = (await db.mediaItem.findFirstOrThrow({ where: { type: 'MOVIE' }, orderBy: { createdAt: 'asc' } })).id;

  // ---------- upgrade: TMDB já autorizado não autoriza o TVmaze ----------
  check('nada foi ao TVmaze enquanto só o TMDB existia', fake.requests.length === 0, fake.requests.length);
  await tmdb('PUT', '/credential', { credential: TOKEN });
  await tmdb('PATCH', '', { consent: true, autoEnrich: true });
  let r = await settings();
  check('TVmaze começa desligado, sem herdar o consentimento', r.status === 200 && !r.body.consent && !r.body.autoEnrich && !r.body.ready && r.body.consentedAt === null && r.body.attribution.license === 'CC BY-SA 4.0' && r.body.attribution.url === 'https://www.tvmaze.com', r.body);
  check('configurações do TVmaze exigem settings.manage', (await settings('GET', '', undefined, user)).status === 403 && (await settings('PATCH', '', { consent: true }, user)).status === 403);
  r = await settings('POST', '/test');
  check('testar sem consentimento: 409', r.status === 409 && r.body.error.code === 'TVMAZE_NOT_READY', r.body);
  r = await settings('PATCH', '', { autoEnrich: true });
  check('automático do TVmaze exige consentimento próprio', r.status === 400 && r.body.error.code === 'TVMAZE_CONSENT_REQUIRED', r.body);
  r = await settings('POST', '/reprocess', {});
  check('reprocessar sem consentimento: 409', r.status === 409 && fake.requests.length === 0, r.body);
  let ben = await detail(benId);
  check('detalhe de série ganha campos vazios', ben.tvmaze.status === 'NONE' && ben.tvmaze.ready === false && ben.attribution === null, ben.tvmaze);
  check('filme não tem TVmaze', (await detail(movieId)).tvmaze === null);

  const oldId = await upload('Desenho Sintetico (2010) S01E01.mkv');
  check('série nova só com TMDB: nada vai ao TVmaze', !!oldId && fake.requests.length === 0, fake.requests.length);

  // ---------- consentimento próprio e lote do acervo, com um fornecedor por obra ----------
  await tmdb('PATCH', '', { consent: false });
  r = await settings('PATCH', '', { consent: true, autoEnrich: true });
  check('ativação sem cadastro nem chave', r.status === 200 && r.body.ready && r.body.autoEnrich && r.body.consentedAt, r.body);
  fake.control.failures = [429];
  r = await settings('POST', '/test');
  check('429 é repetido e o teste conclui', r.body.ok === true && fake.requests.length === 2, [r.body, fake.requests.length]);

  const beforeConflict = fake.requests.length;
  r = await request('PUT', `/api/media/${benId}/tvmaze`, { tvmazeId: 951 });
  const refused = await request('POST', `/api/media/${benId}/tvmaze/refresh`);
  check('série vinculada ao TMDB não é tocada', r.status === 409 && r.body.error.code === 'METADATA_OTHER_PROVIDER' && refused.status === 409 && fake.requests.length === beforeConflict, [r.body, refused.body]);

  fake.requests.length = 0;
  const job = await reprocess();
  check('lote do TVmaze tem job próprio e alcança Não classificados', job.status === 'COMPLETED' && job.provider === 'tvmaze' && job.targetId === 'bulk' && job.result.matched === 1 && job.result.failed === 0, job);
  check('lote não mexe na série do TMDB', (await detail(benId)).tvmaze.status === 'NONE' && !fake.requests.some((q) => q.path === '/shows/951'));

  let cartoon = await detail(oldId);
  const [first, second] = cartoon.series.seasons[0].episodes;
  check('texto puro, gêneros em português e título preservado', cartoon.title === 'Desenho Sintetico' && cartoon.overview === 'Série de 2010 & só texto' && ['Animação', 'Ação', 'Ficção científica'].every((g) => cartoon.genres.includes(g)), cartoon);
  check('episódio preenchido por temporada e número', first.title === 'Piloto TVmaze' && first.overview === 'Sinopse 1x1 de 777' && first.airDate === '2006-01-01' && !second, [first, second]);
  check('nota sem contagem, elenco sem repetição e crédito de origem', cartoon.rating.average === 8.1 && cartoon.rating.votes === null && cartoon.rating.source === 'tvmaze' && cartoon.cast.filter((c) => c.name === 'Voz Sintética').length === 1 && cartoon.attribution.url === 'https://www.tvmaze.com/shows/777/sintetica' && cartoon.attribution.licenseUrl.includes('by-sa/4.0'), [cartoon.rating, cartoon.cast, cartoon.attribution]);
  check('capa, fundo, temporada e foto ficam no servidor', (await has(cartoon.posterUrl, 'original_untouched/1/777.jpg')) && (await has(cartoon.backdropUrl, '/778.jpg')) && (await has(cartoon.series.seasons[0].posterUrl, '/7771.jpg')) && (await has(cartoon.cast[0].profileUrl, '/41.jpg')), [cartoon.posterUrl, cartoon.backdropUrl]);
  check('imagem PNG mantém o tipo', (await content(first.stillUrl))?.headers.get('content-type') === 'image/png', first.stillUrl);
  check('arte do TVmaze exige sessão e acesso', (await call('GET', cartoon.posterUrl)).status === 401 && (await call('GET', cartoon.posterUrl, { cookie: guest })).status === 404);
  check('imagens em pasta própria do cache', readdirSync(join(t.cacheDir, 'tvmaze')).length >= 5);

  // ---------- correção manual por título e ano ----------
  await request('DELETE', `/api/media/${benId}/tmdb`);
  await idle();
  const search = (id, query = '', cookie = admin) => call('GET', `/api/media/${id}/tvmaze/search${query}`, { cookie });
  r = await search(benId);
  check('busca usa título e ano da obra', r.status === 200 && r.body.results.map((x) => `${x.tvmazeId}:${x.year}`).join() === '951:2005' && r.body.results[0].network === 'Canal Sintético', r.body);
  const previewUrl = r.body.results[0].posterUrl;
  r = await search(benId, '?ignoreYear=true');
  check('sem o ano aparecem a original e o remake', r.body.results.map((x) => x.tvmazeId).join() === '951,22084', r.body);
  check('miniatura da busca autenticada', (await has(previewUrl, 'medium_portrait/1/951.jpg')) && (await call('GET', previewUrl)).status === 401 && (await call('GET', previewUrl, { cookie: user })).status === 403, previewUrl);
  check('prévia recusa outro caminho', (await request('GET', '/api/metadata/tvmaze-preview/medium_portrait/1/x.jpg')).status === 404 && (await request('GET', '/api/metadata/tvmaze-preview/outro/1/1.jpg')).status === 404);
  check('busca e vínculo exigem edit_metadata', (await search(benId, '', user)).status === 403 && (await as(user)('PUT', `/api/media/${benId}/tvmaze`, { tvmazeId: 951 })).status === 403);
  r = await search(movieId);
  check('filme é recusado', r.status === 400 && r.body.error.code === 'TVMAZE_SERIES_ONLY', r.body);

  // ---------- falhas do TVmaze na busca e na prévia ----------
  const failing = async (statuses, path) => {
    fake.control.failures = statuses;
    const response = await request('GET', path);
    fake.control.failures = [];
    return response;
  };
  const searchPath = `/api/media/${benId}/tvmaze/search?query=Ben+10`;
  const previewPath = (name) => `/api/metadata/tvmaze-preview/medium_portrait/9/${name}.jpg`;
  for (const [label, statuses, status, code] of [
    ['limite', [429, 429, 429, 429], 429, 'TVMAZE_RATE_LIMITED'],
    ['indisponibilidade', [500, 500], 502, 'TVMAZE_UNAVAILABLE'],
    ['registro ausente', [404], 404, 'NOT_FOUND'],
  ]) {
    for (const [route, path] of [['busca', searchPath], ['prévia', previewPath(status)]]) {
      // A imagem ausente do simulador (888) cobre o 404 da prévia.
      const missing = route === 'prévia' && status === 404;
      r = await failing(missing ? [] : [...statuses], missing ? '/api/metadata/tvmaze-preview/medium_portrait/1/888.jpg' : path);
      check(`${route} com ${label}: ${status} sem expor título ou URL`, r.status === status && r.body.error.code === code && !/https?:|Ben|shows|\.jpg/.test(JSON.stringify(r.body)), [r.status, r.body]);
    }
  }

  for (const [tvmazeId, year] of [[951, 2005], [22084, 2016], [951, 2005]]) {
    await linkTo(benId, tvmazeId);
    ben = await detail(benId);
    check(`vínculo manual para a série de ${year}`, ben.tvmaze.status === 'MATCHED' && ben.tvmaze.tvmazeId === tvmazeId && ben.tvmaze.manual && ben.year === year && ben.overview === `Série de ${year} & só texto` && ben.title === 'Ben 10' && ben.libraryId === system.id, ben);
  }
  await tmdb('PATCH', '', { consent: true });
  r = await request('PUT', `/api/media/${benId}/tmdb`, { tmdbId: 1005, mediaType: 'tv' });
  check('TMDB não sobrepõe o vínculo do TVmaze', r.status === 409 && r.body.error.code === 'METADATA_OTHER_PROVIDER', r.body);

  // ---------- edições manuais ----------
  await request('PATCH', `/api/media/${benId}`, { overview: 'Minha sinopse' });
  await request('PATCH', `/api/episodes/${ben.series.seasons[0].episodes[0].id}`, { title: 'Meu episódio' });
  await run('POST', `/api/media/${benId}/tvmaze/refresh`);
  await reprocess({ refresh: true });
  ben = await detail(benId);
  check('atualizar e lote preservam edições', ben.overview === 'Minha sinopse' && ben.series.seasons[0].episodes[0].title === 'Meu episódio', ben);

  // ---------- arquivos adicionados depois ----------
  await tmdb('PATCH', '', { consent: true, autoEnrich: true });
  let items = await db.mediaItem.count();
  let id = await upload('Ben 10 (2005) S01E02.mkv');
  ben = await detail(benId);
  const second2 = ben.series.seasons[0].episodes.find((e) => e.number === 2);
  check('episódio novo entra na mesma série e usa o fornecedor dela', id === benId && (await db.mediaItem.count()) === items && second2?.overview === 'Sinopse 1x2 de 951' && !!second2.stillUrl && ben.tmdb.status !== 'MATCHED', [second2, ben.tmdb]);

  const newId = await upload('Desenho Novo (2012) S01E01.mkv');
  const fresh = await stateOf(newId, 'MATCHED');
  check('série nova: TMDB primeiro, TVmaze quando não há vínculo', fresh.tmdb.status === 'NOT_FOUND' && fresh.tvmaze.tvmazeId === 778 && !fresh.tvmaze.manual, [fresh.tmdb, fresh.tvmaze]);
  await tmdb('PATCH', '', { consent: false });

  // ---------- imagem que falha: capa tirada do vídeo ----------
  const bareId = await upload('Sem Capa Sintetica (2011) S01E01.mkv');
  const bare = await until('capa de reserva', async () => {
    const body = await detail(bareId);
    return body.tvmaze.status === 'MATCHED' && body.posterUrl ? body : null;
  });
  const frame = await content(bare.posterUrl);
  check('imagem recusada pelo TVmaze: capa gerada pelo FFmpeg', frame?.headers.get('content-type') === 'image/jpeg' && frame.buffer[0] === 0xff && frame.buffer[1] === 0xd8 && !frame.buffer.includes('original_untouched') && !!bare.series.seasons[0].episodes[0].stillUrl, [bare.posterUrl, bare.series.seasons[0].episodes[0]]);

  // ---------- imagem apagada do cache ----------
  cartoon = await detail(oldId);
  const poster = cartoon.posterUrl;
  for (const name of readdirSync(join(t.cacheDir, 'tvmaze'))) rmSync(join(t.cacheDir, 'tvmaze', name));
  r = await call('GET', poster, { cookie: admin });
  check('sem o arquivo, a mesma URL serve o quadro local', r.status === 200 && !r.buffer.includes('original_untouched') && r.headers.get('cache-control') === 'private, no-cache', [r.status, r.headers.get('cache-control')]);
  await restartApi();
  await until('imagem reposta', () => has(poster, 'original_untouched/1/777.jpg'));
  await idle();
  check('manutenção repõe as imagens do TVmaze', (await content(poster)).headers.get('cache-control').includes('immutable'));

  // ---------- "filmes" soltos que são episódios ----------
  const looseId = await upload('Ben 10 Extra.mkv');
  // Simula o nome que a versão anterior não reconhecia na importação.
  await db.mediaFile.updateMany({ where: { version: { mediaItemId: looseId } }, data: { originalFilename: 'Ben 10 1x03.mkv' } });
  const looseFile = await db.mediaFile.findFirstOrThrow({ where: { version: { mediaItemId: looseId } } });
  // Segunda versão no mesmo item, como numa correção manual antiga.
  const extraId = await upload('Ben 10 Outro.mkv');
  const extraFile = await db.mediaFile.findFirstOrThrow({ where: { version: { mediaItemId: extraId } } });
  await db.mediaVersion.update({ where: { id: extraFile.versionId }, data: { mediaItemId: looseId, isPreferred: false } });
  await db.mediaItem.delete({ where: { id: extraId } });
  const renameExtra = (originalFilename) => db.mediaFile.update({ where: { id: extraFile.id }, data: { originalFilename } });
  await request('PUT', '/api/progress', { playableType: 'MEDIA_ITEM', playableId: looseId, positionSeconds: 5, durationSeconds: 20 });
  await request('PUT', `/api/media/${looseId}/favorite`);
  check('episódios soltos exigem edit_metadata', (await as(user)('GET', `/api/media/${benId}/loose-episodes`)).status === 403);
  const versionsOfLoose = () => db.mediaVersion.count({ where: { mediaItemId: looseId } });
  const grouping = (items, target = benId) => request('POST', `/api/media/${target}/loose-episodes`, { items });
  const one = { itemId: looseId, season: 1, episode: 3 };
  for (const [label, name] of [['outro episódio', 'Ben 10 1x04.mkv'], ['outra série', 'Outra Serie 1x03.mkv'], ['outro ano', 'Ben 10 (2016) 1x03.mkv'], ['nome não reconhecido', 'Ben 10 Outro.mkv']]) {
    await renameExtra(name);
    const listed = (await request('GET', `/api/media/${benId}/loose-episodes`)).body.candidates;
    const attempt = await grouping([one]);
    check(`segunda versão com ${label}: item não é candidato e nada muda`, listed.length === 0 && attempt.status === 409 && (await versionsOfLoose()) === 2, [listed, attempt.body]);
  }
  await renameExtra('Ben 10 S01E03.mkv');
  r = await grouping([{ itemId: benId, season: 1, episode: 3 }]);
  check('a própria série é recusada', r.status === 400 && r.body.error.code === 'LOOSE_EPISODE_TARGET' && (await db.mediaItem.count({ where: { id: benId } })) === 1, r.body);
  r = await grouping([{ itemId: benId.toUpperCase(), season: 1, episode: 3 }], benId);
  check('inclusive com outra grafia do identificador', r.status === 400 && r.body.error.code === 'LOOSE_EPISODE_TARGET', r.body);

  const otherId = await upload('Ben 10 Mais.mkv');
  await db.mediaFile.updateMany({ where: { version: { mediaItemId: otherId } }, data: { originalFilename: 'Ben 10 1x02.mkv' } });
  r = await grouping([one, { itemId: otherId, season: 1, episode: 3 }]);
  check('episódios diferentes no mesmo destino: nada é juntado', r.status === 400 && r.body.error.code === 'LOOSE_EPISODE_MIXED' && (await versionsOfLoose()) === 2 && (await db.mediaItem.count({ where: { id: { in: [looseId, otherId] } } })) === 2, r.body);
  await db.mediaItem.update({ where: { id: otherId }, data: { overview: 'Sinopse digitada' } });
  r = await grouping([one, { itemId: otherId, season: 1, episode: 2 }]);
  check('sinopse que seria perdida desfaz o lote inteiro', r.status === 409 && (await versionsOfLoose()) === 2 && (await db.mediaItem.count({ where: { id: { in: [looseId, otherId] } } })) === 2, r.body);
  await db.mediaItem.update({ where: { id: otherId }, data: { overview: null } });
  await db.mediaFile.updateMany({ where: { version: { mediaItemId: otherId } }, data: { originalFilename: 'Outra coisa.mkv' } });

  r = await request('GET', `/api/media/${benId}/loose-episodes`);
  const candidates = r.body.candidates;
  check('o solto é sugerido com temporada e episódio', r.status === 200 && candidates.length === 1 && candidates[0].itemId === looseId && candidates[0].season === 1 && candidates[0].episode === 3 && !candidates[0].exists, r.body);
  r = await request('GET', `/api/media/${movieId}/loose-episodes`);
  check('só séries reúnem episódios', r.status === 400 && r.body.error.code === 'SERIES_ONLY', r.body);
  const group = { items: [{ itemId: looseId, season: 1, episode: 3 }] };
  r = await request('POST', `/api/media/${benId}/loose-episodes`, group);
  check('juntar à série: 200', r.status === 200 && r.body.grouped === 1, r.body);
  await idle();
  ben = await detail(benId);
  const third = ben.series.seasons[0].episodes.find((e) => e.number === 3);
  const moved = await db.mediaFile.findUniqueOrThrow({ where: { id: looseFile.id }, include: { version: true } });
  const movedExtra = await db.mediaFile.findUniqueOrThrow({ where: { id: extraFile.id }, include: { version: true } });
  check('arquivo não muda de lugar e vira o episódio', (await db.mediaItem.count({ where: { id: looseId } })) === 0 && moved.relativePath === looseFile.relativePath && moved.version.episodeId === third?.id, moved.relativePath);
  check('as duas versões seguem juntas, sem perder arquivo', movedExtra.version.episodeId === third?.id && movedExtra.relativePath === extraFile.relativePath && (await db.mediaVersion.count({ where: { episodeId: third?.id } })) === 2);
  check('progresso e favorito são preservados', third?.progress?.positionSeconds === 5 && ben.isFavorite && (await db.playbackHistory.count({ where: { playableId: third.id } })) === 1, [third?.progress, ben.isFavorite]);
  check('o episódio juntado recebe os dados', third?.overview === 'Sinopse 1x3 de 951' && !!third.stillUrl, third);
  r = await request('POST', `/api/media/${benId}/loose-episodes`, group);
  check('repetir o agrupamento: 409', r.status === 409 && r.body.error.code === 'LOOSE_EPISODE_UNAVAILABLE', r.body);

  // ---------- Caixa de entrada de antes da atualização ----------
  const library = await db.library.findUniqueOrThrow({ where: { id: libs['Séries'].id }, include: { folders: { include: { storageLocation: true } } } });
  const [folder] = library.folders;
  const waitingName = 'Ben 10 (2005) S02E01.mkv';
  makeVideo(waitingName);
  const relativePath = [folder.relativePath, waitingName].filter(Boolean).join('/');
  const target = join(folder.storageLocation.path, relativePath);
  copyFileSync(join(t.sources, waitingName), target);
  t.age(target);
  const waiting = await db.inboxFile.create({
    data: { storageLocationId: folder.storageLocationId, libraryId: library.id, relativePath, originalFilename: waitingName, bytes: BigInt(t.sizeOf(target)), status: 'NEEDS_REVIEW' },
  });
  await request('POST', `/api/libraries/${library.id}/scan`);
  await idle();
  const reviewed = await db.inboxFile.findUniqueOrThrow({ where: { id: waiting.id } });
  check('escanear importa o que só não tinha o nome reconhecido', reviewed.status === 'IMPORTED' && !!reviewed.mediaItemId, reviewed.status);

  // ---------- privacidade ----------
  const sent = JSON.stringify(fake.requests.map(({ path, query }) => [path, query]));
  check('só título e identificadores saem', fake.requests.every((q) => q.query.every(([name]) => ['q', 'embed[]'].includes(name))) && !/\.(mp4|mkv)|teste\.local|Temporada|filme|gravacao|S01E|1x0/i.test(sent), sent.slice(0, 600));
  const headers = JSON.stringify(fake.requests.map((q) => q.headers));
  check('nenhuma credencial, cookie ou dado da instalação vai ao TVmaze', fake.requests.every((q) => !q.headers.authorization && !q.headers.cookie && q.headers['user-agent'] === 'Nexora (self-hosted media server)') && !headers.includes(TOKEN.slice(0, 20)) && !headers.includes('teste.local'));

  // ---------- desvincular e retirar o consentimento ----------
  r = await request('DELETE', `/api/media/${newId}/tvmaze`);
  await idle();
  const removed = await detail(newId);
  check('desvincular restaura e remove o crédito', r.status === 204 && removed.tvmaze.status === 'UNLINKED' && removed.overview === null && removed.cast.length === 0 && removed.rating === null && removed.attribution === null && !!removed.posterUrl && (await db.artwork.count({ where: { mediaItemId: newId, localPath: { startsWith: 'tvmaze/' } } })) === 0, removed);
  await reprocess({ refresh: true });
  check('lote não religa o que foi desvinculado', (await detail(newId)).tvmaze.status === 'UNLINKED');
  r = await settings('PATCH', '', { consent: false });
  check('retirar o consentimento desliga o automático', r.status === 200 && !r.body.ready && !r.body.autoEnrich, r.body);
  fake.requests.length = 0;
  await restartApi();
  id = await upload('Desenho Sintetico (2010) S01E02.mkv');
  const blocked = await request('POST', '/api/admin/tvmaze/reprocess', {});
  check('sem consentimento nada sai, e os dados gravados ficam', blocked.status === 409 && id === oldId && fake.requests.length === 0 && (await detail(oldId)).overview === 'Série de 2010 & só texto', fake.requests.length);
  check('TVmaze aparece como fornecedor nos jobs', (await request('GET', '/api/admin/jobs?type=METADATA&limit=100')).body.items.some((entry) => entry.provider === 'tvmaze'));
  items = await db.serverSetting.count({ where: { key: { in: ['tmdb', 'tvmaze'] } } });
  check('consentimentos em registros separados', items === 2, items);
  await tmdb('DELETE', '/credential');
}
