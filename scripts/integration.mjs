// Teste de integração real: PostgreSQL + Redis + FFmpeg + API e worker compilados.
// APAGA o banco indicado (o nome precisa terminar em _test ou _b2) e o DB Redis informado.
// Também cria e derruba o banco <nome>_skip_test (o usuário precisa poder criar bancos).
//   NEXORA_TEST_DATABASE_URL=... NEXORA_TEST_REDIS_URL=redis://host:port/5 \
//   FFMPEG_PATH=... FFPROBE_PATH=... [NEXORA_TEST_DIR=...] node scripts/integration.mjs
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as tus from 'tus-js-client';
import { metadataScenario, startFakeMetadataServers } from './integration-metadata.mjs';
import { startFakeTmdb, tmdbScenario } from './integration-tmdb.mjs';
import { startFakeTvmaze, tvmazeScenario } from './integration-tvmaze.mjs';

// Mesma extração do worker (compilada), para conferir o quadro escolhido.
const { extractRepresentativeThumbnail, THUMBNAIL_PRESETS } = createRequire(import.meta.url)(
  '../packages/media/dist/index.js',
);

const root = resolve(import.meta.dirname, '..');
const databaseUrl = process.env.NEXORA_TEST_DATABASE_URL;
const redisUrl = process.env.NEXORA_TEST_REDIS_URL;
if (!databaseUrl || !redisUrl) throw new Error('Defina NEXORA_TEST_DATABASE_URL e NEXORA_TEST_REDIS_URL.');
if (!/(_test|_b2)$/.test(new URL(databaseUrl).pathname)) throw new Error('Banco de teste deve terminar em _test ou _b2.');

const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const work = resolve(process.env.NEXORA_TEST_DIR || join(tmpdir(), 'nexora-integration'));
const media = join(work, 'media');
const uploads = join(work, 'uploads');
const sources = join(work, 'sources');
const cache = join(work, 'cache');
rmSync(work, { recursive: true, force: true });
for (const dir of [media, uploads, sources, cache]) mkdirSync(dir, { recursive: true });

let passed = 0;
const failures = [];
function check(name, ok, extra) {
  if (ok) {
    passed += 1;
    console.log(`OK   ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL ${name} ${JSON.stringify(extra, (_k, v) => (typeof v === 'bigint' ? String(v) : v))?.slice(0, 900)}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');
const old = (file) => utimesSync(file, new Date(Date.now() - 3_600_000), new Date(Date.now() - 3_600_000));

let seed = 0;
function makeVideo(file, { seconds = 20, size = '640x360', pattern = 'testsrc' } = {}) {
  seed += 1;
  mkdirSync(resolve(file, '..'), { recursive: true });
  execFileSync(ffmpeg, [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `${pattern}=duration=${seconds}:size=${size}:rate=12`,
    '-f', 'lavfi', '-i', `sine=frequency=${300 + seed * 37}:duration=${seconds}`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    '-metadata', `comment=teste-${seed}`, '-shortest', file,
  ]);
  old(file);
  return readFileSync(file);
}

const freePort = () =>
  new Promise((done) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

// ---------- TMDB simulado, em loopback ----------
const jpegFile = join(work, 'sintetico.jpg');
execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=32x48', '-frames:v', '1', jpegFile]);
const fakeTmdb = await startFakeTmdb(readFileSync(jpegFile));
const configDir = join(work, 'config');

// ---------- TVmaze simulado, em loopback ----------
const pngFile = join(work, 'sintetico.png');
execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=32x18', '-frames:v', '1', pngFile]);
const fakeTvmaze = await startFakeTvmaze(readFileSync(jpegFile), readFileSync(pngFile));

// ---------- provedores do motor de metadados simulados, em loopback ----------
const fakeMetadata = await startFakeMetadataServers({ jpeg: readFileSync(jpegFile), png: readFileSync(pngFile) });

// ---------- banco: parte vazia, aplica só a migração inicial e depois atualiza ----------
const db = new PrismaClient({ datasourceUrl: databaseUrl });
async function wipeDatabase() {
  await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS public CASCADE');
  await db.$executeRawUnsafe('CREATE SCHEMA public');
}
const prismaCli = join(root, 'node_modules/prisma/build/index.js');
const migrate = (args, url = databaseUrl) =>
  execFileSync(process.execPath, [prismaCli, ...args], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

await wipeDatabase();
const prismaDir = join(root, 'packages/database/prisma');
const initOnly = join(work, 'init-only');
cpSync(join(prismaDir, 'schema.prisma'), join(initOnly, 'schema.prisma'), { recursive: true });
cpSync(join(prismaDir, 'migrations/migration_lock.toml'), join(initOnly, 'migrations/migration_lock.toml'));
cpSync(join(prismaDir, 'migrations/20261227000000_init'), join(initOnly, 'migrations/20261227000000_init'), { recursive: true });
migrate(['migrate', 'deploy', '--schema', join(initOnly, 'schema.prisma')]);
// Dados de uma instalação antiga que precisam sobreviver à atualização.
await db.$executeRawUnsafe(`INSERT INTO "StorageLocation" ("id","name","path","updatedAt") VALUES ('00000000-0000-4000-8000-000000000001','antigo','/antigo',now())`);
await db.$executeRawUnsafe(`INSERT INTO "InboxFile" ("id","storageLocationId","relativePath","bytes","updatedAt") VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000000001','a.mkv',1,now())`);
await db.$executeRawUnsafe(`INSERT INTO "Role" ("id","name","updatedAt") VALUES ('00000000-0000-4000-8000-000000000002','antigo',now())`);
await db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","name","passwordHash","roleId","updatedAt") VALUES ('00000000-0000-4000-8000-000000000003','antigo@teste.local','antigo','x','00000000-0000-4000-8000-000000000002',now())`);
await db.$executeRawUnsafe(`INSERT INTO "UserPreference" ("userId","language") VALUES ('00000000-0000-4000-8000-000000000003','en')`);
migrate(['migrate', 'deploy', '--schema', join(prismaDir, 'schema.prisma')]);
const oldPreference = await db.userPreference.findFirstOrThrow();
check('upgrade mantém preferências antigas sem interface escolhida', oldPreference.language === 'en' && oldPreference.uiVariant === null, oldPreference);
const [column] = await db.$queryRawUnsafe(`SELECT column_default FROM information_schema.columns WHERE table_name = 'UserPreference' AND column_name = 'accentColor'`);
check('upgrade muda o default da cor sem reescrever o valor gravado', oldPreference.accentColor === '#7c5cff' && column.column_default.includes('#ECEAE4'), [oldPreference, column]);
// O setup exige um banco sem usuários.
await db.$executeRawUnsafe('DELETE FROM "User"');
await db.$executeRawUnsafe('DELETE FROM "Role"');
const [{ count }] = await db.$queryRawUnsafe('SELECT count(*)::int AS count FROM "InboxFile"');
check('upgrade da migração inicial preserva dados', count === 1, count);
let drift;
try {
  drift = migrate(['migrate', 'diff', '--from-url', databaseUrl, '--to-schema-datamodel', join(prismaDir, 'schema.prisma'), '--exit-code']);
} catch (error) {
  drift = error.stdout;
}
check('sem diferença entre migrações e schema', /No difference/.test(drift), drift);
await db.$executeRawUnsafe('DELETE FROM "InboxFile"; ');
await db.$executeRawUnsafe('DELETE FROM "StorageLocation"');

const redis = new Redis(redisUrl);
await redis.flushdb();

// ---------- processos ----------
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  NEXORA_PORT: String(port),
  NEXORA_MEDIA_ROOTS: media,
  NEXORA_UPLOADS_DIR: uploads,
  NEXORA_CACHE_DIR: cache,
  NEXORA_MAX_UPLOAD_BYTES: String(500 * 1024 ** 2),
  NEXORA_UPLOAD_RESERVE_BYTES: String(1024 ** 2),
  CORS_ORIGINS: '',
  NEXORA_SETUP_SKIP: 'true',
  NEXORA_CONFIG_DIR: configDir,
  // Nunca a credencial de quem roda o teste, e nunca o TMDB real.
  NEXORA_TMDB_CREDENTIAL: '',
  NEXORA_TMDB_TEST_URL: fakeTmdb.url,
  // Nunca o TVmaze real.
  NEXORA_TVMAZE_TEST_URL: fakeTvmaze.url,
  // Nunca AniList, Kitsu, Jikan ou Wikidata reais.
  NEXORA_METADATA_TEST_URLS: JSON.stringify(
    Object.fromEntries(['anilist', 'kitsu', 'jikan', 'wikidata'].map((id) => [id, fakeMetadata.url])),
  ),
  NODE_ENV: 'test',
};
let logs = '';
function start(entry, overrides = {}) {
  const child = spawn(process.execPath, [entry], { cwd: root, env: { ...env, ...overrides }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => (logs += d));
  child.stderr.on('data', (d) => (logs += d));
  return child;
}
const stop = (child) =>
  new Promise((done) => {
    if (!child || child.exitCode !== null) return done();
    child.once('exit', done);
    child.kill();
  });

let api = start('apps/api/dist/main.js');
let worker;

async function call(method, path, { body, cookie, headers = {}, raw, server = base } = {}) {
  const res = await fetch(server + path, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const buffer = Buffer.from(await res.arrayBuffer());
  let json = null;
  if (buffer.length && res.headers.get('content-type')?.includes('json')) json = JSON.parse(buffer.toString());
  return { status: res.status, body: json, buffer, headers: res.headers };
}
async function until(label, fn, timeout = 60_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await fn().catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Tempo esgotado: ${label}\n${logs.slice(-3000)}`);
    await sleep(250);
  }
}
const b64 = (v) => Buffer.from(v).toString('base64');
const meta = (values) => Object.entries(values).map(([k, v]) => `${k} ${b64(v)}`).join(',');
const TUS = { 'tus-resumable': '1.0.0' };

let admin;
const create = (length, metadata, cookie = admin) =>
  call('POST', '/api/uploads', { cookie, headers: { ...TUS, 'upload-length': String(length), 'upload-metadata': meta(metadata) } });
const patch = (url, offset, chunk, cookie = admin, extra = {}) =>
  call('PATCH', url, {
    cookie,
    raw: chunk,
    headers: { ...TUS, 'content-type': 'application/offset+octet-stream', 'upload-offset': String(offset), ...extra },
  });
const head = (url, cookie = admin) => call('HEAD', url, { cookie, headers: TUS });
async function sendWhole(buffer, metadata, cookie = admin) {
  const created = await create(buffer.length, metadata, cookie);
  if (created.status !== 201) throw new Error(`POST ${created.status} ${JSON.stringify(created.body)}`);
  const url = created.headers.get('location');
  const done = await patch(url, 0, buffer, cookie);
  if (done.status !== 204) throw new Error(`PATCH ${done.status}`);
  return url;
}
const settled = (url, cookie = admin) =>
  until(`processamento ${url}`, async () => {
    const r = await call('GET', url, { cookie });
    return ['COMPLETED', 'FAILED'].includes(r.body.status) ? r.body : null;
  });

/** Espera o worker terminar tudo: miniaturas mantêm vídeos abertos (e o Windows não deixa renomear). */
const idle = () =>
  until('fila vazia', async () => (await db.processingJob.count({ where: { status: { in: ['QUEUED', 'RUNNING'] } } })) === 0, 120_000);

const isJpeg = (res) =>
  res.status === 200 && res.headers.get('content-type') === 'image/jpeg' && res.buffer[0] === 0xff && res.buffer[1] === 0xd8;
const local = (url) => !!url?.startsWith('/api/artwork/');
const artworkOf = (id) =>
  until(`arte de ${id}`, async () => {
    const r = await call('GET', `/api/media/${id}`, { cookie: admin });
    return local(r.body.posterUrl) && local(r.body.backdropUrl) ? r.body : null;
  });

/** PATCH que anuncia o restante, envia só uma parte e derruba a conexão. */
function interruptedPatch(url, offset, buffer, send) {
  return new Promise((done) => {
    const request = http.request(base + url, {
      method: 'PATCH',
      headers: {
        ...TUS,
        cookie: admin,
        'content-type': 'application/offset+octet-stream',
        'upload-offset': String(offset),
        'content-length': String(buffer.length - offset),
      },
    });
    request.on('error', () => undefined);
    request.write(buffer.subarray(offset, offset + send), () => setTimeout(() => { request.destroy(); done(); }, 300));
  });
}

async function scan(libraryId) {
  const started = await call('POST', `/api/libraries/${libraryId}/scan`, { cookie: admin });
  if (![200, 202].includes(started.status)) throw new Error(`scan ${started.status} ${JSON.stringify(started.body)}`);
  return until('scan', async () => {
    const jobs = await call('GET', '/api/admin/jobs?type=SCAN&limit=50', { cookie: admin });
    const job = jobs.body.items.find((j) => j.id === started.body.jobId);
    return ['COMPLETED', 'FAILED'].includes(job?.status) ? job : null;
  });
}

// ---------- "Pular configuração": banco próprio e limpo, numa API extra sem worker ----------
async function skipSetupScenario() {
  const url = new URL(databaseUrl);
  const name = `${decodeURIComponent(url.pathname.slice(1))}_skip_test`;
  url.pathname = `/${name}`;
  const drop = () => db.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}"`);
  await drop();
  await db.$executeRawUnsafe(`CREATE DATABASE "${name}"`);

  const skipDb = new PrismaClient({ datasourceUrl: url.href });
  const port = await freePort();
  const server = `http://127.0.0.1:${port}`;
  const dirs = { media: join(work, 'media-skip'), uploads: join(work, 'uploads-skip'), cache: join(work, 'cache-skip') };
  for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true });
  const request = (method, path, options) => call(method, path, { ...options, server });
  let extra;
  const boot = async (flag) => {
    await stop(extra);
    extra = start('apps/api/dist/main.js', {
      DATABASE_URL: url.href,
      NEXORA_PORT: String(port),
      NEXORA_MEDIA_ROOTS: dirs.media,
      NEXORA_UPLOADS_DIR: dirs.uploads,
      NEXORA_CACHE_DIR: dirs.cache,
      NEXORA_SETUP_SKIP: flag,
    });
    await until('API extra', async () => (await request('GET', '/api/health')).status === 200);
    await until('papéis da API extra', async () => (await skipDb.role.count()) > 0);
  };
  try {
    migrate(['migrate', 'deploy', '--schema', join(prismaDir, 'schema.prisma')], url.href);

    await boot('false');
    let status = (await request('GET', '/api/setup/status')).body;
    check('pular desligado: status não oferece', status.needsSetup === true && status.skipAvailable === false, status);
    let r = await request('POST', '/api/setup/skip');
    check('pular desligado: 403 sem criar nada', r.status === 403 && r.body.error.code === 'SETUP_SKIP_DISABLED' && !r.headers.get('set-cookie') && (await skipDb.user.count()) === 0 && (await skipDb.library.count()) === 0, r.body);

    await boot('true');
    status = (await request('GET', '/api/setup/status')).body;
    check('pular ligado: status oferece', status.needsSetup === true && status.skipAvailable === true, status);
    r = await request('POST', '/api/setup/skip', { headers: { origin: 'http://outro.exemplo' } });
    check('pular recusa origem de outro site', r.status === 403 && r.body.error.code === 'ORIGIN_NOT_ALLOWED' && (await skipDb.user.count()) === 0, r.body);

    // Dois cliques ao mesmo tempo: o lock no PostgreSQL deixa passar um só.
    const both = await Promise.all([request('POST', '/api/setup/skip'), request('POST', '/api/setup/skip')]);
    const done = both.find((res) => res.status === 201);
    const lost = both.find((res) => res !== done);
    check('pular concorrente: um 201 e um 409', !!done && lost.status === 409 && lost.body.error.code === 'SETUP_ALREADY_COMPLETED', both.map((res) => [res.status, res.body?.error]));
    const { user, credentials } = done.body;
    const setCookie = done.headers.get('set-cookie') ?? '';
    check('pular devolve administrador e credenciais', Object.keys(done.body).sort().join() === 'credentials,user' && user.role.name === 'Administrator' && user.email === 'admin@nexora.local' && credentials.email === user.email && credentials.password.length >= 24, [user, Object.keys(done.body)]);
    check('pular cria a sessão em cookie HttpOnly', /^nexora_session_http=[^;]+;.*HttpOnly/i.test(setCookie), setCookie.replace(/=[^;]+/, '=…'));
    const cookie = setCookie.split(';')[0];
    r = await request('GET', '/api/auth/me', { cookie });
    check('cookie do pular é do administrador', r.status === 200 && r.body.user.id === user.id && r.body.user.permissions.length > 0 && r.body.user.role.name === 'Administrator', r.body);
    const only = (await request('GET', '/api/libraries', { cookie })).body;
    check('pular cria só Não classificados, com pasta reservada', only.length === 1 && only[0].name === 'Não classificados' && only[0].isSystem === true && only[0].folderCount === 1 && only[0].folders[0].path.endsWith('.nexora-unclassified') && existsSync(join(dirs.media, '.nexora-unclassified')), only);
    status = (await request('GET', '/api/setup/status')).body;
    check('depois de pular o setup está concluído', status.needsSetup === false && status.skipAvailable === false && status.serverName === 'Nexora' && status.language === 'pt-BR' && status.defaultUiVariant === 'MINIMAL' && status.availableRoots.length === 0, status);
    r = await request('POST', '/api/setup/skip');
    check('pular de novo: 409 sem novo usuário', r.status === 409 && r.body.error.code === 'SETUP_ALREADY_COMPLETED' && !r.headers.get('set-cookie') && (await skipDb.user.count()) === 1, [r.status, r.body]);
    r = await request('POST', '/api/auth/login', { body: credentials });
    check('credenciais devolvidas fazem login', r.status === 200 && r.body.user.id === user.id, r.body);

    const stored = await skipDb.user.findFirstOrThrow();
    const records = JSON.stringify([stored, await skipDb.auditLog.findMany(), await skipDb.serverSetting.findMany()]);
    const flag = await skipDb.serverSetting.findUnique({ where: { key: 'setup.completed' } });
    check('senha só em hash: fora do banco, da auditoria e dos logs', stored.passwordHash.startsWith('$argon2id$') && !records.includes(credentials.password) && !logs.includes(credentials.password), stored.email);
    check('pular fica registrado', flag?.value.skipped === true && (await skipDb.auditLog.count({ where: { action: 'setup.skipped', userId: user.id } })) === 1, flag);
  } finally {
    await stop(extra);
    await skipDb.$disconnect();
    await drop().catch((error) => console.log(`Banco extra não removido: ${error.message}`));
  }
  const [left] = await db.$queryRawUnsafe('SELECT count(*)::int AS count FROM pg_database WHERE datname = $1', name);
  check('banco extra removido', left.count === 0, left);
}

try {
  await until('API', async () => (await call('GET', '/api/health')).status === 200);
  await skipSetupScenario();
  worker = start('apps/worker/dist/main.js');

  await until('papéis', async () => (await db.role.count()) > 0);
  await sleep(1000);
  check('nenhuma biblioteca antes do setup', (await db.library.count()) === 0 && !existsSync(join(media, '.nexora-unclassified')));

  const setup = await call('POST', '/api/setup', {
    body: {
      language: 'pt-BR',
      serverName: 'Integração',
      admin: { name: 'Admin', email: 'admin@teste.local', password: 'frase longa 42' },
      storageLocations: [{ name: 'Disco', path: media }],
      libraries: [
        { name: 'Filmes', type: 'MOVIE', autoOrganize: true, storageLocationPath: media, folderPath: 'filmes' },
        { name: 'Séries', type: 'SERIES', autoOrganize: true, storageLocationPath: media, folderPath: 'series' },
        { name: 'Anime', type: 'ANIME', autoOrganize: false, storageLocationPath: media, folderPath: 'anime' },
      ],
    },
  });
  check('setup', setup.status === 201, setup.body);
  admin = setup.headers.get('set-cookie').split(';')[0];
  const users = await db.user.count();
  const skipped = await call('POST', '/api/setup/skip');
  const skipStatus = (await call('GET', '/api/setup/status')).body;
  check('servidor já configurado: pular dá 409 sem criar usuário', skipped.status === 409 && skipped.body.error.code === 'SETUP_ALREADY_COMPLETED' && skipStatus.skipAvailable === false && (await db.user.count()) === users, [skipped.status, skipped.body, skipStatus]);
  const openapi = (await call('GET', '/api/openapi.json')).body;
  check('OpenAPI lista a rota de pular', !!openapi?.paths?.['/api/setup/skip']?.post, Object.keys(openapi?.paths ?? {}).filter((p) => p.includes('setup')));
  const libs = Object.fromEntries((await call('GET', '/api/libraries', { cookie: admin })).body.map((l) => [l.name, l]));

  // ---------- protocolo ----------
  let r = await call('OPTIONS', '/api/uploads');
  check('OPTIONS tus', r.status === 204 && r.headers.get('tus-extension') === 'creation,termination' && r.headers.get('tus-max-size') === env.NEXORA_MAX_UPLOAD_BYTES, [r.status, [...r.headers]]);
  r = await call('POST', '/api/uploads', { headers: TUS });
  check('upload exige sessão', r.status === 401, r.body);
  r = await call('POST', '/api/uploads', { cookie: admin, headers: { 'upload-length': '10' } });
  check('sem Tus-Resumable: 412', r.status === 412, r.body);
  check('tamanho zero', (await create(0, { filename: 'a.mp4' })).status === 400);
  check('tamanho acima do máximo', (await create(10 ** 10, { filename: 'a.mp4' })).status === 413);
  check('nome com caminho', (await create(10, { filename: '../a.mp4' })).body.error.code === 'INVALID_FILE_NAME');
  check('extensão não suportada', (await create(10, { filename: 'a.exe' })).status === 415);
  const unclassified = libs['Não classificados'];
  check('setup cria Não classificados uma vez, em pasta reservada', unclassified?.isSystem === true && unclassified.folderCount === 1 && unclassified.folders[0].path.endsWith('.nexora-unclassified') && (await db.library.count({ where: { isSystem: true } })) === 1, unclassified);
  const implicit = await create(10, { filename: 'a.mp4', mode: 'auto' });
  check('auto sem biblioteca usa Não classificados', implicit.status === 201 && (await call('GET', implicit.headers.get('location'), { cookie: admin })).body.libraryId === unclassified.id, implicit.body);
  await call('DELETE', implicit.headers.get('location'), { cookie: admin, headers: TUS });

  // Sem Content-Length o Node envia em chunked.
  const emptyUrl = (await create(10, { filename: 'chunk.mp4' })).headers.get('location');
  const chunked = await new Promise((done, fail) => {
    const request = http.request(base + emptyUrl, {
      method: 'PATCH',
      headers: { ...TUS, cookie: admin, 'content-type': 'application/offset+octet-stream', 'upload-offset': '0' },
    });
    request.on('response', (response) => {
      response.resume();
      done(response.statusCode);
    });
    request.on('error', fail);
    request.write('abc');
    request.end();
  });
  check('PATCH chunked: 411', chunked === 411 && (await head(emptyUrl)).headers.get('upload-offset') === '0', chunked);
  await call('DELETE', emptyUrl, { cookie: admin, headers: TUS });

  // ---------- pastas de bibliotecas não se sobrepõem ----------
  const disk = (await call('GET', '/api/storage/locations', { cookie: admin })).body[0];
  for (const [label, path] of [['igual', 'filmes'], ['dentro', 'filmes/4k'], ['raiz', '']]) {
    const res = await call('POST', '/api/libraries', { cookie: admin, body: { name: `Sobreposta ${label}`, type: 'MOVIE', folders: [{ storageLocationId: disk.id, path }] } });
    check(`pasta sobreposta (${label}): 409`, res.status === 409 && res.body.error.code === 'LIBRARY_FOLDER_OVERLAP', res.body);
  }
  check('pasta recusada não é criada', !existsSync(join(media, 'filmes/4k')));
  const moved = await call('PATCH', `/api/libraries/${libs.Anime.id}`, { cookie: admin, body: { folders: [{ storageLocationId: disk.id, path: 'series/x' }] } });
  check('edição sobreposta: 409', moved.status === 409 && !existsSync(join(media, 'series/x')), moved.body);

  // ---------- filme: 2 blocos, offset errado, interrupção e retomada ----------
  const movie = makeVideo(join(sources, 'Filme.Teste.2025.1080p.mp4'), { seconds: 90, size: '1280x720' });
  const created = await create(movie.length, { filename: 'Filme.Teste.2025.1080p.mp4', libraryId: libs.Filmes.id, mode: 'auto', filetype: 'video/mp4' });
  const movieUrl = created.headers.get('location');
  check('POST cria upload', created.status === 201 && created.headers.get('upload-offset') === '0' && movieUrl, created.body);
  const half = Math.floor(movie.length / 3);
  r = await patch(movieUrl, 0, movie.subarray(0, half));
  check('PATCH 1º bloco', r.status === 204 && r.headers.get('upload-offset') === String(half), [r.status, r.body]);
  r = await head(movieUrl);
  check('HEAD offset', r.headers.get('upload-offset') === String(half) && r.headers.get('upload-length') === String(movie.length) && r.headers.get('cache-control') === 'no-store', [...r.headers]);
  r = await patch(movieUrl, 0, movie.subarray(0, 10));
  check('offset errado: 409', r.status === 409 && r.body.error.code === 'UPLOAD_OFFSET_MISMATCH' && r.headers.get('upload-offset') === String(half), r.body);
  r = await patch(movieUrl, half, Buffer.concat([movie.subarray(half), Buffer.from('x')]));
  check('excedente: 413', r.status === 413, r.body);
  await interruptedPatch(movieUrl, half, movie, half);
  const resumed = await until('offset após queda', async () => {
    const h = await head(movieUrl);
    return Number(h.headers.get('upload-offset')) > half ? Number(h.headers.get('upload-offset')) : null;
  });
  check('interrupção mantém bytes gravados', resumed > half && resumed < movie.length, { resumed, half, total: movie.length });
  // Como o tus-js-client, repete enquanto o servidor ainda encerra a escrita anterior (423).
  r = await until('liberação da trava', async () => {
    const offset = Number((await head(movieUrl)).headers.get('upload-offset'));
    const attempt = await patch(movieUrl, offset, movie.subarray(offset));
    return attempt.status === 423 ? null : attempt;
  }, 5000);
  check('retomada conclui', r.status === 204 && r.headers.get('upload-offset') === String(movie.length), [r.status, r.body]);
  const movieUpload = await settled(movieUrl);
  check('filme organizado automaticamente', movieUpload.status === 'COMPLETED' && movieUpload.processing?.mediaItemId && !movieUpload.processing.inboxFileId, movieUpload);
  check('não expõe caminhos', !JSON.stringify(movieUpload).includes('.incoming') && !('tempPath' in movieUpload), movieUpload);
  const movieId = movieUpload.processing.mediaItemId;
  const moviePath = join(media, 'filmes/Filme Teste (2025)/Filme Teste (2025) - 720p.mp4');
  check('arquivo no destino organizado e íntegro', existsSync(moviePath) && sha(readFileSync(moviePath)) === sha(movie), readdirSync(join(media, 'filmes'), { recursive: true }));
  check('sem sobra em .incoming/.partial', readdirSync(join(uploads, '.incoming')).length === 0 && readdirSync(join(uploads, '.partial')).length === 0);
  r = await head(movieUrl);
  check('HEAD após concluir', r.headers.get('upload-offset') === String(movie.length), [...r.headers]);

  // ---------- miniaturas do filme ----------
  const movieArt = await artworkOf(movieId);
  const poster = await call('GET', movieArt.posterUrl, { cookie: admin });
  const backdrop = await call('GET', movieArt.backdropUrl, { cookie: admin });
  check('filme ganha capa e fundo JPEG', isJpeg(poster) && isJpeg(backdrop) && sha(poster.buffer) !== sha(backdrop.buffer), [movieArt.posterUrl, poster.status, backdrop.status]);
  check('arte com cache privado e imutável', poster.headers.get('cache-control') === 'private, max-age=604800, immutable' && poster.headers.get('content-length') === String(poster.buffer.length), [...poster.headers]);
  r = await call('HEAD', movieArt.posterUrl, { cookie: admin });
  check('HEAD da arte sem corpo', r.status === 200 && r.buffer.length === 0 && r.headers.get('content-length') === String(poster.buffer.length), [...r.headers]);
  check('arte exige sessao', (await call('GET', movieArt.posterUrl)).status === 401);
  check('arte inexistente: 404', (await call('GET', '/api/artwork/00000000-0000-4000-8000-000000000000', { cookie: admin })).status === 404);
  r = await call('GET', `/api/libraries/${libs.Filmes.id}/items`, { cookie: admin });
  check('cartão usa a mesma arte', r.body.items[0].posterUrl === movieArt.posterUrl && r.body.items[0].backdropUrl === movieArt.backdropUrl, r.body);

  // ---------- série com tus-js-client real (aborta e retoma) ----------
  for (const n of [1, 2]) {
    const name = `Serie.Teste.S01E0${n}.1080p.mkv`;
    // Padrões distintos: as duas miniaturas nunca coincidem por acaso.
    const buffer = makeVideo(join(sources, name), { pattern: n === 1 ? 'testsrc' : 'testsrc2' });
    const options = {
      endpoint: `${base}/api/uploads`,
      headers: { Cookie: admin },
      metadata: { filename: name, libraryId: libs['Séries'].id, mode: 'auto', filetype: 'video/x-matroska' },
      chunkSize: Math.ceil(buffer.length / 3),
      retryDelays: null,
    };
    let url;
    await new Promise((done, fail) => {
      const upload = new tus.Upload(buffer, {
        ...options,
        onChunkComplete: () => {
          url = upload.url;
          upload.abort().then(done, fail);
        },
        onError: fail,
      });
      upload.start();
    });
    await new Promise((done, fail) => new tus.Upload(buffer, { ...options, uploadUrl: url, onSuccess: done, onError: fail }).start());
    const state = await settled(new URL(url).pathname);
    check(`tus-js-client aborta/retoma E0${n} e importa`, state.status === 'COMPLETED' && !!state.processing?.mediaItemId, state);
  }
  r = await call('GET', `/api/libraries/${libs['Séries'].id}/items`, { cookie: admin });
  check('uma série, sem duplicar', r.body.total === 1 && r.body.items[0].title === 'Serie Teste', r.body);
  const seriesId = r.body.items[0].id;
  r = await call('GET', `/api/media/${seriesId}`, { cookie: admin });
  const episodes = r.body.series.seasons[0].episodes;
  check('detalhe da série', episodes.length === 2 && r.body.playableFileId === null && r.body.versions.length === 0, r.body);
  const seriesArt = await until('miniaturas dos episódios', async () => {
    const d = (await call('GET', `/api/media/${seriesId}`, { cookie: admin })).body;
    return local(d.posterUrl) && local(d.backdropUrl) && d.series.seasons[0].episodes.every((e) => local(e.stillUrl)) ? d : null;
  });
  const stills = [];
  for (const [index, episode] of seriesArt.series.seasons[0].episodes.entries()) {
    const image = await call('GET', episode.stillUrl, { cookie: admin });
    const { durationSeconds } = await db.mediaVersion.findFirstOrThrow({ where: { episodeId: episode.id } });
    const expected = join(work, `esperado-${index}.jpg`);
    await extractRepresentativeThumbnail(join(sources, `Serie.Teste.S01E0${index + 1}.1080p.mkv`), expected, {
      ffmpegPath: ffmpeg,
      seed: `${episode.id}:still`,
      durationSeconds,
      preset: THUMBNAIL_PRESETS.still,
    });
    check(`miniatura do E0${index + 1} é o quadro representativo do episódio`, isJpeg(image) && sha(image.buffer) === sha(readFileSync(expected)), [episode.stillUrl, image.status]);
    stills.push(sha(image.buffer));
  }
  check('miniaturas dos episódios diferem entre si', stills.length === 2 && stills[0] !== stills[1], stills);
  r = await call('GET', `/api/episodes/${episodes[0].id}`, { cookie: admin });
  check('detalhe do episódio traz a miniatura', r.body.stillUrl === seriesArt.series.seasons[0].episodes[0].stillUrl, r.body);
  check('série com uma única capa e um fundo', (await db.artwork.count({ where: { mediaItemId: seriesId } })) === 2);
  const nextOf = async (id) => (await call('GET', `/api/episodes/${id}/playback`, { cookie: admin })).body.nextEpisode;
  let next = await nextOf(episodes[0].id);
  check('playback informa o próximo episódio', next?.id === episodes[1].id && next.seasonNumber === 1 && next.number === 2 && next.durationSeconds > 19 && next.progress === null, next);
  check('último episódio: nextEpisode null', (await nextOf(episodes[1].id)) === null);
  const nextFiles = { version: { episodeId: episodes[1].id } };
  await db.mediaFile.updateMany({ where: nextFiles, data: { availability: 'UNAVAILABLE' } });
  check('próximo indisponível é ignorado', (await nextOf(episodes[0].id)) === null);
  await db.mediaFile.updateMany({ where: nextFiles, data: { availability: 'AVAILABLE' } });
  check('arquivo da série no padrão', existsSync(join(media, 'series/Serie Teste/Temporada 01/Serie Teste - S01E01.mkv')), readdirSync(join(media, 'series'), { recursive: true }));

  // ---------- duplicado, corrompido e cancelamento ----------
  let url = await sendWhole(movie, { filename: 'Filme.Teste.2025.copia.mp4', libraryId: libs.Filmes.id, mode: 'auto' });
  let state = await settled(url);
  check('conteúdo duplicado vai para a caixa de entrada', !!state.processing?.inboxFileId && /mesmo conteúdo/.test(state.processing.error), state);
  const duplicateInbox = state.processing.inboxFileId;
  url = await sendWhole(randomBytes(5000), { filename: 'Quebrado (2020).mp4', libraryId: libs.Filmes.id, mode: 'auto' });
  state = await settled(url);
  check('corrompido: FAILED legível e arquivo mantido', state.status === 'FAILED' && /corrompido|incompatível/.test(state.processing.error) && readdirSync(join(uploads, '.incoming')).length === 2, state);
  r = await call('POST', `${url}/reprocess`, { cookie: admin });
  check('reprocessar', r.status === 202 && ['PROCESSING', 'FAILED'].includes(r.body.status), r.body);
  state = await settled(url);
  r = await call('DELETE', url, { cookie: admin, headers: TUS });
  check('terminar upload com falha', r.status === 204 && (await call('GET', url, { cookie: admin })).body.status === 'CANCELLED', r.body);
  r = await create(100, { filename: 'parcial.mp4' });
  url = r.headers.get('location');
  await patch(url, 0, Buffer.alloc(40));
  r = await call('DELETE', url, { cookie: admin, headers: TUS });
  check('cancelar parcial', r.status === 204 && (await head(url)).status === 404 && readdirSync(join(uploads, '.partial')).length === 0, r.status);

  await idle();
  // ---------- worker parado: fila persistente ----------
  await stop(worker);
  const manual = makeVideo(join(sources, 'gravacao.mp4'));
  url = await sendWhole(manual, { filename: 'gravacao.mp4', mode: 'inbox' });
  r = await call('GET', url, { cookie: admin });
  check('sem worker fica PROCESSING', r.body.status === 'PROCESSING', r.body);
  worker = start('apps/worker/dist/main.js');
  state = await settled(url);
  check('worker retoma a fila', state.status === 'COMPLETED' && !!state.processing.inboxFileId, state);
  const inboxId = state.processing.inboxFileId;

  // ---------- caixa de entrada ----------
  await stop(worker);
  const queued = await call('POST', `/api/inbox/${inboxId}/reprocess`, { cookie: admin });
  await call('POST', `/api/inbox/${inboxId}/ignore`, { cookie: admin });
  worker = start('apps/worker/dist/main.js');
  await until('job de item encerrado', async () => (await call('GET', '/api/admin/jobs?type=PROBE', { cookie: admin })).body.items.find((j) => j.id === queued.body.jobId)?.status === 'COMPLETED');
  check('worker não reabre item ignorado', (await call('GET', `/api/inbox/${inboxId}`, { cookie: admin })).body.status === 'IGNORED');
  await call('POST', `/api/inbox/${inboxId}/restore`, { cookie: admin });
  r = await call('GET', '/api/inbox', { cookie: admin });
  check('lista da caixa de entrada', r.body.total === 2 && r.body.items.every((i) => i.previewAvailable && i.probeAvailable && i.source === 'UPLOAD') && !JSON.stringify(r.body).includes(uploads.replaceAll('\\', '\\\\')), r.body);
  r = await call('GET', `/api/inbox/${inboxId}/stream`, { cookie: admin, headers: { range: 'bytes=0-9' } });
  check('pré-visualização com Range', r.status === 206 && r.buffer.equals(manual.subarray(0, 10)), r.status);
  r = await call('PATCH', `/api/inbox/${inboxId}`, { cookie: admin, body: { suggestion: { title: 'Aniversário', year: 2023 } } });
  check('editar sugestão', r.status === 200 && r.body.suggestion.title === 'Aniversário' && r.body.status === 'NEEDS_REVIEW', r.body);
  r = await call('POST', `/api/inbox/${inboxId}/reprocess`, { cookie: admin });
  const probeJob = r.body.jobId;
  await until('reprocesso', async () => (await call('GET', '/api/admin/jobs?type=PROBE', { cookie: admin })).body.items.find((j) => j.id === probeJob)?.status === 'COMPLETED');
  r = await call('GET', `/api/inbox/${inboxId}`, { cookie: admin });
  check('reprocessar preserva correções', r.body.suggestion.title === 'Aniversário', r.body);
  r = await call('POST', `/api/inbox/${inboxId}/commit`, { cookie: admin, body: { libraryId: libs['Séries'].id, title: 'X' } });
  check('série exige temporada/episódio', r.status === 400 && r.body.error.code === 'EPISODE_REQUIRED', r.body);
  r = await call('POST', `/api/inbox/${inboxId}/commit`, { cookie: admin, body: { libraryId: libs['Séries'].id, type: 'MOVIE', title: 'X' } });
  check('filme em biblioteca de séries: 400', r.status === 400 && r.body.error.code === 'INVALID_TYPE', r.body);
  const commit = { libraryId: libs.Filmes.id, type: 'MOVIE', title: 'Aniversário', year: 2023 };
  r = await call('POST', `/api/inbox/${inboxId}/commit`, { cookie: admin, body: commit });
  check('commit manual', r.status === 200 && r.body.mediaItemId && r.body.inboxFile.status === 'IMPORTED' && existsSync(join(media, 'filmes/Aniversário (2023)/Aniversário (2023) - SD.mp4')), r.body);
  const committedArt = await artworkOf(r.body.mediaItemId);
  check('commit manual gera capa e fundo', isJpeg(await call('GET', committedArt.posterUrl, { cookie: admin })), committedArt.posterUrl);
  const again = await call('POST', `/api/inbox/${inboxId}/commit`, { cookie: admin, body: commit });
  check('commit idempotente', again.body.mediaItemId === r.body.mediaItemId, again.body);
  r = await call('POST', `/api/inbox/${duplicateInbox}/ignore`, { cookie: admin });
  check('ignorar move para a lixeira', r.status === 204 && readdirSync(join(uploads, '.trash')).length === 1, r.body);
  r = await call('GET', '/api/inbox', { cookie: admin });
  check('ignorados saem da lista', r.body.total === 0, r.body);
  r = await call('GET', `/api/inbox/${duplicateInbox}`, { cookie: admin });
  check('item ignorado: canRestore', r.body.canRestore === true && r.body.canDecide === true, r.body);
  r = await call('POST', `/api/inbox/${duplicateInbox}/restore`, { cookie: admin });
  check('restaurar devolve o upload para .incoming', r.status === 200 && r.body.status === 'NEEDS_REVIEW' && r.body.previewAvailable && readdirSync(join(uploads, '.trash')).length === 0, r.body);
  r = await call('POST', `/api/inbox/${duplicateInbox}/restore`, { cookie: admin });
  check('restaurar item aberto: 409', r.status === 409 && r.body.error.code === 'INBOX_NOT_IGNORED', r.body);
  await call('POST', `/api/inbox/${duplicateInbox}/ignore`, { cookie: admin });

  // ---------- indexação de pastas ----------
  makeVideo(join(media, 'series/Outra Serie/Temporada 03/Episodio 07.mkv'));
  makeVideo(join(media, 'series/Outra Serie/Outra.Serie.S02E05.1080p.mkv'));
  writeFileSync(join(media, 'series/Outra Serie/Outra.Serie.S02E05.1080p.pt-BR.srt'), '1\n00:00:01,000 --> 00:00:02,500\nOlá\n');
  writeFileSync(join(media, 'series/Outra Serie/Quebrado.S01E09.mkv'), randomBytes(3000));
  old(join(media, 'series/Outra Serie/Quebrado.S01E09.mkv'));
  makeVideo(join(media, 'series/.oculto.S01E01.mkv'));
  let job = await scan(libs['Séries'].id);
  check('scan de séries', job.status === 'COMPLETED' && job.result.indexed === 2 && job.result.inbox === 1 && job.result.failed === 1, job);
  check('scan não move arquivos', existsSync(join(media, 'series/Outra Serie/Temporada 03/Episodio 07.mkv')));
  job = await scan(libs['Séries'].id);
  check('rescan idempotente', job.result.indexed === 0 && job.result.inbox === 0 && job.result.unavailable === 0 && job.result.found === 5, job.result);
  await idle();
  const fromScan = { episode: { versions: { some: { files: { some: { relativePath: { contains: 'Outra Serie' } } } } } } };
  const indexedStills = await db.artwork.findMany({ where: fromScan });
  check('scan gera miniatura do que indexou', indexedStills.length === 2, indexedStills);
  await db.artwork.delete({ where: { id: indexedStills[0].id } });
  await scan(libs['Séries'].id);
  await idle();
  const restoredStills = await db.artwork.findMany({ where: fromScan });
  check('scan completa miniatura que falta', restoredStills.length === 2 && !restoredStills.some((a) => a.id === indexedStills[0].id), restoredStills);
  // Cache apagado (só desta série): uma miniatura de episódio e a capa da série somem do disco.
  const scannedSeries = await db.mediaItem.findFirstOrThrow({ where: { title: 'Outra Serie' } });
  const seriesPoster = () => db.artwork.findFirstOrThrow({ where: { mediaItemId: scannedSeries.id, type: 'POSTER' } });
  const lost = [restoredStills[0], await seriesPoster()];
  for (const art of lost) rmSync(join(cache, art.localPath));
  await scan(libs['Séries'].id);
  await idle();
  const rebuilt = [await db.artwork.findFirstOrThrow({ where: { episodeId: lost[0].episodeId } }), await seriesPoster()];
  check('scan recria imagens apagadas do cache', rebuilt.every((a, i) => a.id !== lost[i].id && existsSync(join(cache, a.localPath))), [lost, rebuilt]);
  const anime = join(media, 'anime/Anime - 125.mkv');
  makeVideo(anime);
  job = await scan(libs.Anime.id);
  r = await call('GET', `/api/libraries/${libs.Anime.id}/items`, { cookie: admin });
  const animeDetail = (await call('GET', `/api/media/${r.body.items[0].id}`, { cookie: admin })).body;
  check('numeração absoluta', animeDetail.series.seasons[0].number === 1 && animeDetail.series.seasons[0].episodes[0].absoluteNumber === 125, animeDetail);
  r = await call('GET', '/api/inbox', { cookie: admin });
  const scanned = r.body.items.find((i) => i.source === 'STORAGE');
  check('arquivo não analisável na caixa de entrada', scanned?.status === 'NEEDS_REVIEW' && scanned.fileName === 'Quebrado.S01E09.mkv', r.body);

  r = await call('GET', `/api/libraries/${libs['Séries'].id}/items?q=outra`, { cookie: admin });
  const otherId = r.body.items[0].id;
  const other = (await call('GET', `/api/media/${otherId}`, { cookie: admin })).body;
  const s2 = other.series.seasons.find((s) => s.number === 2).episodes[0];
  r = await call('GET', `/api/episodes/${s2.id}/playback`, { cookie: admin });
  const subtitle = r.body.subtitleTracks[0];
  check('sidecar de legenda', subtitle?.language === 'pt-BR' && subtitle.url, r.body);
  r = await call('GET', subtitle.url, { cookie: admin });
  check('SRT convertido para WebVTT', r.headers.get('content-type').startsWith('text/vtt') && r.buffer.toString().startsWith('WEBVTT\n\n') && r.buffer.toString().includes('00:00:01.000 --> 00:00:02.500'), r.buffer.toString());

  // ---------- ignorados do armazenamento e montagem ausente ----------
  const broken = join(media, 'series/Outra Serie/Quebrado.S01E09.mkv');
  await call('POST', `/api/inbox/${scanned.id}/ignore`, { cookie: admin });
  await scan(libs['Séries'].id);
  const status = async () => (await call('GET', `/api/inbox/${scanned.id}`, { cookie: admin })).body.status;
  check('ignorado inalterado continua ignorado', (await status()) === 'IGNORED');
  r = await call('POST', `/api/inbox/${scanned.id}/restore`, { cookie: admin });
  check('restaurar item do armazenamento', r.status === 200 && r.body.status === 'NEEDS_REVIEW', r.body);
  await call('POST', `/api/inbox/${scanned.id}/ignore`, { cookie: admin });
  writeFileSync(broken, randomBytes(4000));
  old(broken);
  await scan(libs['Séries'].id);
  check('ignorado que mudou volta para revisão', (await status()) === 'NEEDS_REVIEW');

  const stored = await db.storageLocation.findUniqueOrThrow({ where: { id: disk.id } });
  await db.storageLocation.update({ where: { id: disk.id }, data: { filesystemId: 'outro' } });
  await scan(libs['Séries'].id);
  check('id de dispositivo novo com arquivos presentes é adotado', (await db.storageLocation.findUniqueOrThrow({ where: { id: disk.id } })).filesystemId === stored.filesystemId);
  await idle();
  // Ponto de montagem vazio: outro sistema de arquivos e nenhum arquivo conhecido.
  const empty = join(work, 'media-desmontada');
  renameSync(media, empty);
  mkdirSync(join(media, 'series'), { recursive: true });
  await db.storageLocation.update({ where: { id: disk.id }, data: { filesystemId: 'outro' } });
  const offlineJob = await scan(libs['Séries'].id);
  await call('POST', `/api/storage/locations/${disk.id}/check`, { cookie: admin });
  const offline = (await call('GET', '/api/storage/locations', { cookie: admin })).body[0];
  check('montagem ausente não marca arquivos como sumidos', offlineJob.status === 'FAILED' && offline.status === 'UNAVAILABLE' && (await db.mediaFile.count({ where: { availability: 'UNAVAILABLE' } })) === 0, [offlineJob, offline]);
  rmSync(media, { recursive: true, force: true });
  renameSync(empty, media);
  await db.storageLocation.update({ where: { id: disk.id }, data: { filesystemId: stored.filesystemId } });
  await call('POST', `/api/storage/locations/${disk.id}/check`, { cookie: admin });

  // ---------- commit de arquivos que já estão no armazenamento ----------
  const loose = join(media, 'series/avulsos');
  const inPlaceBytes = makeVideo(join(loose, 'gravacao-a.mp4'));
  makeVideo(join(loose, 'gravacao-b.mp4'));
  writeFileSync(join(loose, 'gravacao-b.srt'), '1\n00:00:01,000 --> 00:00:02,000\nOi\n');
  await scan(libs['Séries'].id);
  const pending = (await call('GET', '/api/inbox?limit=50', { cookie: admin })).body.items;
  const [a, b] = ['gravacao-a.mp4', 'gravacao-b.mp4'].map((n) => pending.find((i) => i.fileName === n));
  const asEpisode = (episodeNumber, extra = {}) => ({ libraryId: libs['Séries'].id, title: 'Avulsa', seasonNumber: 1, episodeNumber, ...extra });
  r = await call('POST', `/api/inbox/${a.id}/commit`, { cookie: admin, body: asEpisode(1) });
  check('commit sem mover (preserva estrutura)', r.status === 200 && r.body.episodeId && sha(readFileSync(join(loose, 'gravacao-a.mp4'))) === sha(inPlaceBytes), r.body);
  r = await call('POST', `/api/inbox/${b.id}/commit`, { cookie: admin, body: asEpisode(2, { organize: true }) });
  const organized = join(media, 'series/Avulsa/Temporada 01');
  check('commit organizando move vídeo e legenda', r.status === 200 && !existsSync(join(loose, 'gravacao-b.mp4')) && existsSync(join(organized, 'Avulsa - S01E02.mp4')) && existsSync(join(organized, 'Avulsa - S01E02.srt')), r.body);
  r = await call('GET', `/api/episodes/${r.body.episodeId}/playback`, { cookie: admin });
  check('legenda acompanha o episódio movido', (await call('GET', r.body.subtitleTracks[0].url, { cookie: admin })).status === 200, r.body);

  // ---------- catálogo ----------
  r = await call('PATCH', `/api/media/${movieId}`, { cookie: admin, body: { genres: ['Ação', 'Drama'], overview: 'Sinopse', contentRating: '12' } });
  check('editar metadados', r.status === 200 && r.body.genres.join() === 'Ação,Drama' && r.body.lockedFields.includes('overview'), r.body);
  r = await call('GET', '/api/search?q=acao', { cookie: admin });
  check('busca por gênero sem acento', r.body.total === 1 && r.body.items[0].id === movieId, r.body);
  r = await call('GET', '/api/search?q=aniversario&year=2023&type=MOVIE&sort=-year', { cookie: admin });
  check('busca por título e filtros', r.body.total === 1, r.body);
  r = await call('GET', `/api/libraries/${libs.Filmes.id}/items?sort=recent&genre=drama`, { cookie: admin });
  check('itens com filtro', r.body.total === 1 && r.body.items[0].genres.length === 2, r.body);
  r = await call('PATCH', `/api/episodes/${s2.id}`, { cookie: admin, body: { seasonNumber: 3, episodeNumber: 7 } });
  check('conflito de episódio: 409', r.status === 409 && r.body.error.code === 'EPISODE_CONFLICT', r.body);
  r = await call('PATCH', `/api/episodes/${s2.id}`, { cookie: admin, body: { seasonNumber: 4, episodeNumber: 1, title: 'Corrigido' } });
  check('corrigir episódio', r.status === 200 && r.body.seasonNumber === 4 && r.body.title === 'Corrigido', r.body);
  job = await scan(libs['Séries'].id);
  r = await call('GET', `/api/episodes/${s2.id}`, { cookie: admin });
  check('rescan preserva correção manual', r.body.seasonNumber === 4, r.body);
  const s3 = other.series.seasons.find((s) => s.number === 3).episodes[0];
  next = await nextOf(s3.id);
  check('próximo atravessa temporadas', next?.id === s2.id && next.seasonNumber === 4 && next.title === 'Corrigido', next);
  await call('PATCH', `/api/episodes/${s2.id}`, { cookie: admin, body: { seasonNumber: 0, episodeNumber: 1 } });
  check('especiais não continuam temporadas regulares nem o contrário', (await nextOf(s3.id)) === null && (await nextOf(s2.id)) === null);
  await call('PATCH', `/api/episodes/${s2.id}`, { cookie: admin, body: { seasonNumber: 4, episodeNumber: 1 } });
  check('filme não tem próximo episódio', (await call('GET', `/api/media/${movieId}/playback`, { cookie: admin })).body.nextEpisode === null);
  for (const flag of ['favorite', 'watchlist']) {
    await call('PUT', `/api/media/${movieId}/${flag}`, { cookie: admin });
    r = await call('PUT', `/api/media/${movieId}/${flag}`, { cookie: admin });
    check(`${flag} idempotente`, r.status === 204 && (await call('GET', `/api/me/${flag}s`.replace('watchlists', 'watchlist'), { cookie: admin })).body.total === 1, r.body);
  }

  // ---------- streaming ----------
  r = await call('GET', `/api/media/${movieId}/playback`, { cookie: admin });
  const playback = r.body;
  check('playback direct play', playback.method === 'DIRECT_PLAY' && playback.mimeType === 'video/mp4' && playback.resume === null && playback.streamUrl === `/api/stream/files/${playback.fileId}`, playback);
  r = await call('GET', playback.streamUrl, { cookie: admin });
  check('200 idêntico ao original', r.status === 200 && sha(r.buffer) === sha(movie) && r.headers.get('accept-ranges') === 'bytes', r.status);
  for (const [range, from, to] of [['bytes=100-199', 100, 199], [`bytes=${movie.length - 50}-`, movie.length - 50, movie.length - 1], ['bytes=-10', movie.length - 10, movie.length - 1]]) {
    r = await call('GET', playback.streamUrl, { cookie: admin, headers: { range } });
    check(`206 ${range}`, r.status === 206 && r.buffer.equals(movie.subarray(from, to + 1)) && r.headers.get('content-range') === `bytes ${from}-${to}/${movie.length}`, [...r.headers]);
  }
  r = await call('GET', playback.streamUrl, { cookie: admin, headers: { range: `bytes=${movie.length}-` } });
  check('416', r.status === 416 && r.headers.get('content-range') === `bytes */${movie.length}`, r.status);
  r = await call('HEAD', playback.streamUrl, { cookie: admin });
  check('HEAD sem corpo', r.status === 200 && r.buffer.length === 0 && r.headers.get('content-length') === String(movie.length), [...r.headers]);
  check('stream exige sessão', (await call('GET', playback.streamUrl)).status === 401);
  check('traversal na rota', [400, 404].includes((await call('GET', '/api/stream/files/..%2f..%2fetc', { cookie: admin })).status));
  writeFileSync(join(work, 'segredo.mp4'), 'segredo');
  const row = await db.mediaFile.findUniqueOrThrow({ where: { id: playback.fileId } });
  await db.mediaFile.update({ where: { id: row.id }, data: { relativePath: '../segredo.mp4' } });
  r = await call('GET', playback.streamUrl, { cookie: admin });
  check('traversal no banco é recusado sem vazar caminho', r.status === 404 && r.body.error.code === 'FILE_UNAVAILABLE' && !JSON.stringify(r.body).includes('segredo'), r.body);
  await db.mediaFile.update({ where: { id: row.id }, data: { relativePath: row.relativePath } });

  // ---------- progresso ----------
  const save = (position, extra = {}) =>
    call('PUT', '/api/progress', { cookie: admin, body: { playableType: 'MEDIA_ITEM', playableId: movieId, positionSeconds: position, durationSeconds: 90, ...extra } });
  r = await save(30, { deviceName: 'teste' });
  check('salvar progresso', r.status === 200 && r.body.progress.percentage === 33 && !r.body.progress.completed, r.body);
  check('progresso inválido', (await save(500)).status === 400 && (await save(-1)).status === 400);
  r = await save(30, { durationSeconds: 0 });
  check('duração 0 do cliente usa a do servidor', r.status === 200 && r.body.progress.durationSeconds > 89, r.body);
  r = await call('GET', `/api/progress?playableType=MEDIA_ITEM&playableId=${movieId}`, { cookie: admin });
  check('consultar progresso', r.body.progress.positionSeconds === 30, r.body);
  r = await call('GET', `/api/media/${movieId}/playback`, { cookie: admin });
  check('retomar', r.body.resume.positionSeconds === 30, r.body.resume);
  await call('PUT', '/api/progress', { cookie: admin, body: { playableType: 'EPISODE', playableId: episodes[1].id, positionSeconds: 5, durationSeconds: 20 } });
  r = await call('GET', '/api/home', { cookie: admin });
  const sections = Object.fromEntries(r.body.sections.map((s) => [s.id, s]));
  const episodeCard = sections.continueWatching?.items.find((i) => i.type === 'EPISODE');
  check('home: continuar assistindo', sections.continueWatching.items.length === 2 && episodeCard.title === 'Serie Teste · S01E02' && episodeCard.mediaItemId === seriesId && episodeCard.episodeId === episodes[1].id, r.body);
  check('home: somente seções com itens', r.body.sections.every((s) => s.items.length > 0) && !!sections.recentlyAdded && !!sections.favorites && !!sections.unwatched, Object.keys(sections));
  r = await save(86);
  check('concluído em 95%', r.body.progress.completed && r.body.progress.percentage === 100, r.body);
  r = await call('GET', '/api/search?watched=true', { cookie: admin });
  check('filtro assistidos', r.body.total === 1 && r.body.items[0].id === movieId, r.body);
  r = await call('GET', '/api/me/history', { cookie: admin });
  check('histórico', r.body.total === 2 && r.body.items[0].media.id === movieId && r.body.items[0].positionSeconds === 86, r.body);

  // ---------- disco indisponível ----------
  const location = (await call('GET', '/api/storage/locations', { cookie: admin })).body[0];
  await idle();
  renameSync(join(media, 'filmes'), join(work, 'filmes-fora'));
  await call('POST', `/api/storage/locations/${location.id}/check`, { cookie: admin });
  r = await call('GET', `/api/media/${movieId}`, { cookie: admin });
  check('sumiu: UNAVAILABLE sem apagar', r.body.availability === 'UNAVAILABLE' && r.body.versions.length === 1 && r.body.progress.completed, r.body);
  check('playback 409', (await call('GET', `/api/media/${movieId}/playback`, { cookie: admin })).body.error.code === 'MEDIA_UNAVAILABLE');
  check('stream 410', (await call('GET', playback.streamUrl, { cookie: admin })).status === 410);
  job = await scan(libs.Filmes.id);
  check('scan com pasta ausente falha claro', job.status === 'FAILED' && /indisponível/.test(job.error), job);
  renameSync(join(work, 'filmes-fora'), join(media, 'filmes'));
  await call('POST', `/api/storage/locations/${location.id}/check`, { cookie: admin });
  r = await call('GET', `/api/media/${movieId}`, { cookie: admin });
  check('voltou: AVAILABLE', r.body.availability === 'AVAILABLE', r.body);

  // ---------- jobs ----------
  r = await call('POST', `/api/admin/jobs/${job.id}/retry`, { cookie: admin });
  check('retry de job', r.status === 202, r.body);
  await until('retry', async () => (await call('GET', '/api/admin/jobs?status=QUEUED', { cookie: admin })).body.total === 0 && (await call('GET', '/api/admin/jobs?status=RUNNING', { cookie: admin })).body.total === 0);
  await stop(worker);
  const first = await call('POST', `/api/libraries/${libs.Filmes.id}/scan`, { cookie: admin });
  const second = await call('POST', `/api/libraries/${libs.Filmes.id}/scan`, { cookie: admin });
  check('scan não duplica job ativo', first.status === 202 && second.status === 200 && first.body.jobId === second.body.jobId, [first.body, second.body]);
  r = await call('POST', `/api/admin/jobs/${first.body.jobId}/cancel`, { cookie: admin });
  check('cancelar job na fila', r.status === 200 && r.body.status === 'CANCELLED', r.body);
  worker = start('apps/worker/dist/main.js');

  // ---------- interface e versão ----------
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  r = await call('GET', '/api/setup/status');
  check('status: versão e interface padrão', r.body.version === version && r.body.defaultUiVariant === 'MINIMAL' && /^Nexora /.test(r.body.versionName), r.body);
  r = await call('PATCH', '/api/admin/settings/ui', { cookie: admin, body: { defaultUiVariant: 'BETA' } });
  const inherited = (await call('GET', '/api/auth/me', { cookie: admin })).body.user.preferences;
  check('padrão do servidor vale para quem não escolheu', r.status === 200 && inherited.uiVariant === 'BETA' && inherited.uiVariantOverride === null, [r.body, inherited]);
  r = await call('PATCH', '/api/auth/preferences', { cookie: admin, body: { uiVariant: 'MINIMAL' } });
  const chosen = (await call('GET', '/api/auth/me', { cookie: admin })).body.user.preferences;
  check('escolha do usuário persiste', r.status === 200 && chosen.uiVariant === 'MINIMAL' && chosen.uiVariantOverride === 'MINIMAL', [r.body, chosen]);
  r = await call('PATCH', '/api/auth/preferences', { cookie: admin, body: { uiVariant: null } });
  check('voltar ao padrão', r.body.user.preferences.uiVariant === 'BETA', r.body);
  r = await call('PATCH', '/api/auth/preferences', { cookie: admin, body: { accentColor: '#9ccb9a', reduceMotion: true } });
  let saved = (await call('GET', '/api/auth/me', { cookie: admin })).body.user.preferences;
  check('cor e movimento persistem', r.status === 200 && saved.accentColor === '#9CCB9A' && saved.reduceMotion === true && saved.uiVariant === 'BETA', [r.body, saved]);
  r = await call('PATCH', '/api/auth/preferences', { cookie: admin, body: { accentColor: null, reduceMotion: null } });
  saved = r.body.user.preferences;
  check('cor e movimento voltam ao padrão', saved.accentColor === '#ECEAE4' && saved.reduceMotion === false, r.body);
  check('cor fora da paleta: 400', (await call('PATCH', '/api/auth/preferences', { cookie: admin, body: { accentColor: '#000000' } })).status === 400);
  check('preferência exige sessão', (await call('PATCH', '/api/auth/preferences', { body: { uiVariant: 'BETA' } })).status === 401);

  // ---------- permissões ----------
  const roles = Object.fromEntries((await call('GET', '/api/admin/roles', { cookie: admin })).body.map((x) => [x.name, x]));
  const login = async (email, roleName) => {
    await call('POST', '/api/admin/users', { cookie: admin, body: { name: email, email, password: 'outra frase 99', roleId: roles[roleName].id } });
    const res = await call('POST', '/api/auth/login', { body: { email, password: 'outra frase 99' } });
    return res.headers.get('set-cookie').split(';')[0];
  };
  const user = await login('user@teste.local', 'User');
  const guest = await login('guest@teste.local', 'Guest');
  check('sem acesso: mídia 404', (await call('GET', `/api/media/${movieId}`, { cookie: user })).status === 404);
  const hidden = (await call('GET', `/api/media/${movieId}`, { cookie: admin })).body;
  const hiddenStill = (await call('GET', `/api/episodes/${episodes[0].id}`, { cookie: admin })).body.stillUrl;
  check('sem acesso: arte 404', (await call('GET', hidden.posterUrl, { cookie: user })).status === 404 && (await call('GET', hidden.backdropUrl, { cookie: guest })).status === 404 && (await call('GET', hiddenStill, { cookie: user })).status === 404, [hidden.posterUrl, hiddenStill]);
  check('sem acesso: stream 404', (await call('GET', playback.streamUrl, { cookie: user })).status === 404);
  check('sem acesso: home e busca vazias', (await call('GET', '/api/home', { cookie: user })).body.sections.length === 0 && (await call('GET', '/api/search', { cookie: user })).body.total === 0);
  check('sem acesso: upload para biblioteca', (await create(10, { filename: 'a.mp4', libraryId: libs.Filmes.id }, user)).status === 404);
  check('convidado não envia', (await create(10, { filename: 'a.mp4' }, guest)).status === 403);
  r = await create(10, { filename: 'a.mp4' }, user);
  check('upload de outro usuário é invisível', r.status === 201 && (await head(r.headers.get('location'), guest)).status === 403, r.body);
  const mine = await call('GET', '/api/uploads', { cookie: user });
  check('lista só os próprios', mine.body.total === 1, mine.body);
  check('não edita metadados', (await call('PATCH', `/api/media/${movieId}`, { cookie: user, body: { title: 'x' } })).status === 403);
  check('usuário comum não define o padrão do servidor', (await call('PATCH', '/api/admin/settings/ui', { cookie: user, body: { defaultUiVariant: 'MINIMAL' } })).status === 403);
  check('não vê jobs', (await call('GET', '/api/admin/jobs', { cookie: user })).status === 403);
  check('não vê caixa alheia', (await call('GET', '/api/inbox', { cookie: user })).body.total === 0 && (await call('GET', `/api/inbox/${scanned.id}`, { cookie: user })).status === 404);

  // ---------- uploads e caixa de entrada de terceiros ----------
  const manager = await login('manager@teste.local', 'Content Manager');
  const theirs = makeVideo(join(sources, 'do-usuario.mp4'));
  const theirUrl = await sendWhole(theirs, { filename: 'do-usuario.mp4', mode: 'inbox' }, user);
  const theirInbox = (await settled(theirUrl, user)).processing.inboxFileId;
  const itemUrl = `/api/inbox/${theirInbox}`;
  const access = { libraryId: libs.Filmes.id, title: 'Do Usuário' };
  r = await call('PATCH', itemUrl, { cookie: user, body: { suggestion: { title: 'Meu vídeo' } } });
  check('dono edita a própria sugestão', r.status === 200, r.body);
  check('flags do dono sem edit_metadata', r.body.canEdit === true && r.body.canDecide === false && r.body.canRestore === false, r.body);
  r = await call('GET', theirUrl, { cookie: user });
  check('upload próprio: owned e inboxStatus', r.body.owned === true && r.body.processing.inboxStatus === 'NEEDS_REVIEW', r.body);
  r = await call('GET', theirUrl, { cookie: admin });
  const listed = (await call('GET', '/api/uploads?limit=100', { cookie: admin })).body.items.find((u) => u.id === r.body.id);
  check('upload alheio: owned=false', r.body.owned === false && listed.owned === false, [r.body, listed]);
  check('dono sem edit_metadata não importa', (await call('POST', `${itemUrl}/commit`, { cookie: user, body: access })).status === 403);
  check('dono sem edit_metadata não ignora', (await call('POST', `${itemUrl}/ignore`, { cookie: user })).status === 403);
  const foreign = await Promise.all([
    call('GET', itemUrl, { cookie: manager }),
    call('GET', `${itemUrl}/stream`, { cookie: manager }),
    call('POST', `${itemUrl}/ignore`, { cookie: manager }),
    call('POST', `${itemUrl}/commit`, { cookie: manager, body: access }),
  ]);
  check('editor não vê nem decide upload alheio', foreign.every((x) => x.status === 404), foreign.map((x) => x.status));
  r = await call('GET', '/api/inbox?limit=50', { cookie: manager });
  check('editor sem biblioteca não vê itens dela', r.body.total === 0, r.body);
  await call('PATCH', `/api/libraries/${libs['Séries'].id}`, { cookie: admin, body: { roleIds: [roles.Administrator.id, roles['Content Manager'].id] } });
  r = await call('GET', '/api/inbox?limit=50', { cookie: manager });
  check('editor com acesso vê itens do armazenamento', r.body.total > 0 && r.body.items.every((i) => i.source === 'STORAGE'), r.body);
  r = await call('POST', `/api/inbox/${scanned.id}/ignore`, { cookie: manager });
  check('editor com acesso ignora item do armazenamento', r.status === 204, r.body);

  const managerUpload = (await create(10, { filename: 'm.mp4' }, manager)).headers.get('location');
  check('Administrator lê upload alheio', (await call('GET', managerUpload, { cookie: admin })).status === 200);
  check('Administrator não cancela upload alheio', (await call('DELETE', managerUpload, { cookie: admin, headers: TUS })).status === 404);
  check('Administrator não reprocessa upload alheio', (await call('POST', `${theirUrl}/reprocess`, { cookie: admin })).status === 404);
  r = await call('POST', `${itemUrl}/commit`, { cookie: admin, body: access });
  check('Administrator importa upload alheio', r.status === 200 && r.body.inboxFile.status === 'IMPORTED', r.body);

  // ---------- login ----------
  const credentials = (password, extra = {}) => ({ body: { email: 'guest@teste.local', password, ...extra } });
  await call('POST', '/api/auth/login', credentials('outra frase 99', { deviceName: '  TV da sala  ' }));
  check('login registra o nome do dispositivo', (await db.device.count({ where: { name: 'TV da sala' } })) === 1);
  for (let i = 0; i < 5; i += 1) await call('POST', '/api/auth/login', credentials('errada'));
  const guestRow = await db.user.findUniqueOrThrow({ where: { email: 'guest@teste.local' } });
  const wait = guestRow.lockedUntil - Date.now();
  check('bloqueio de 1 min após 5 falhas', guestRow.failedLoginAttempts === 5 && wait > 30_000 && wait <= 60_000, [guestRow.failedLoginAttempts, wait]);

  // ---------- limpeza de jobs e temporários ----------
  const longAgo = new Date(Date.now() - 40 * 86_400_000);
  const stale = await db.processingJob.create({ data: { type: 'SCAN', status: 'COMPLETED', createdAt: longAgo, finishedAt: longAgo } });
  const recentTemporary = join(media, 'filmes', 'x.mp4.00000000-0000-4000-8000-000000000000.tmp');
  writeFileSync(recentTemporary, 'x');
  const orphan = join(cache, 'thumbnails', '00000000-0000-4000-8000-000000000000.jpg');
  writeFileSync(orphan, 'x');
  old(orphan);
  await idle();
  const imagesBefore = readdirSync(join(cache, 'thumbnails')).length;
  await stop(worker);
  worker = start('apps/worker/dist/main.js');
  await until('limpeza', async () => !(await db.processingJob.findUnique({ where: { id: stale.id } })));
  check('jobs antigos expurgados; temporário recente mantido', existsSync(recentTemporary) && (await db.processingJob.count()) > 0);
  await until('limpeza do cache', async () => !existsSync(orphan));
  const referenced = await db.artwork.findMany({ where: { localPath: { not: null } } });
  check('limpeza apaga só a imagem órfã', readdirSync(join(cache, 'thumbnails')).length === imagesBefore - 1 && referenced.every((a) => existsSync(join(cache, a.localPath))), [imagesBefore, referenced.length]);
  await idle();

  r = await call('GET', '/api/admin/overview', { cookie: admin });
  const actual = { movies: await db.mediaItem.count({ where: { type: 'MOVIE' } }), series: await db.mediaItem.count({ where: { type: 'SERIES' } }), episodes: await db.episode.count() };
  check('visão geral com números reais', r.body.metrics.movies === 3 && actual.movies === 3 && r.body.metrics.series === actual.series && r.body.metrics.episodes === actual.episodes && r.body.metrics.activeUploads === 2 && r.body.metrics.pendingJobs === 0 && r.body.metrics.storageUsedByMediaBytes > movie.length, [r.body.metrics, actual]);
  r = await call('GET', '/api/openapi.json');
  check('OpenAPI inclui novos endpoints', ['/api/libraries/move', '/api/libraries/batch', '/api/uploads', '/api/inbox/{id}/restore', '/api/inbox/{id}/commit', '/api/stream/files/{fileId}', '/api/home', '/api/artwork/{id}', '/api/admin/jobs'].every((p) => r.body.paths[p]), Object.keys(r.body.paths ?? {}));
  // ---------- Não classificados: envio sem destino, ACL e duplicados ----------
  const libraryList = async (cookie) => (await call('GET', '/api/libraries', { cookie })).body;
  check('quem envia vê a biblioteca de sistema; convidado não', (await libraryList(user)).some((l) => l.isSystem) && !(await libraryList(admin)).every((l) => !l.isSystem));
  const guest2 = await login('guest2@teste.local', 'Guest');
  check('convidado sem Não classificados', !(await libraryList(guest2)).some((l) => l.isSystem));

  const personal = makeVideo(join(sources, 'ferias na praia.mp4'));
  url = await sendWhole(personal, { filename: 'ferias na praia.mp4' }, user);
  state = await settled(url, user);
  check('envio sem destino é importado em Não classificados', state.status === 'COMPLETED' && state.libraryId === unclassified.id && state.duplicate === false && !!state.processing?.mediaItemId && !state.processing.inboxFileId, state);
  const personalId = state.processing.mediaItemId;
  let detail = (await call('GET', `/api/media/${personalId}`, { cookie: user })).body;
  const personalPlay = (await call('GET', `/api/media/${personalId}/playback`, { cookie: user })).body;
  r = await call('GET', personalPlay.streamUrl, { cookie: user });
  check('e reproduz para quem enviou', r.status === 200 && sha(r.buffer) === sha(personal), r.status);
  check('convidado não alcança a obra', (await call('GET', `/api/media/${personalId}`, { cookie: guest2 })).status === 404 && (await call('GET', personalPlay.streamUrl, { cookie: guest2 })).status === 404);

  url = await sendWhole(personal, { filename: 'ferias copia.mp4' }, user);
  state = await settled(url, user);
  check('REVIEW: duplicado vai para a caixa de entrada', state.duplicate === false && !!state.processing?.inboxFileId, state);

  r = await call('PATCH', '/api/auth/preferences', { cookie: user, body: { duplicatePolicy: 'SKIP', hideEmptySystemLibrary: true } });
  const prefs = (await call('GET', '/api/auth/me', { cookie: user })).body.user.preferences;
  check('preferências de envio persistem', r.status === 200 && prefs.duplicatePolicy === 'SKIP' && prefs.hideEmptySystemLibrary === true && prefs.defaultLibraryId === null, prefs);
  url = await sendWhole(personal, { filename: 'ferias outra copia.mp4' }, user);
  state = await settled(url, user);
  check('SKIP: descartado como duplicado', state.status === 'COMPLETED' && state.duplicate === true && !state.processing.inboxFileId && state.processing.mediaItemId === personalId, state);

  r = await call('PATCH', '/api/auth/preferences', { cookie: user, body: { defaultLibraryId: libs.Filmes.id } });
  check('padrão sem acesso: 404', r.status === 404, r.body);
  await call('PATCH', '/api/auth/preferences', { cookie: admin, body: { defaultLibraryId: libs.Filmes.id } });
  url = (await create(10, { filename: 'p.mp4' })).headers.get('location');
  check('envio sem destino segue o padrão do usuário', (await call('GET', url, { cookie: admin })).body.libraryId === libs.Filmes.id);
  await call('DELETE', url, { cookie: admin, headers: TUS });
  await call('PATCH', '/api/auth/preferences', { cookie: admin, body: { defaultLibraryId: null } });

  r = await call('DELETE', `/api/libraries/${unclassified.id}`, { cookie: admin });
  const rename = await call('PATCH', `/api/libraries/${unclassified.id}`, { cookie: admin, body: { name: 'Outro' } });
  const same = await call('PATCH', `/api/libraries/${unclassified.id}`, { cookie: admin, body: { name: unclassified.name, type: 'MIXED', roleIds: unclassified.roleIds } });
  check('biblioteca de sistema é protegida', r.status === 409 && rename.body.error.code === 'LIBRARY_PROTECTED' && same.status === 200, [r.body, rename.body, same.body]);
  r = await call('POST', '/api/libraries', { cookie: admin, body: { name: 'Invasora', type: 'MIXED', folders: [{ storageLocationId: disk.id, path: '.nexora-unclassified' }] } });
  check('pasta reservada é recusada', r.status === 409 && r.body.error.code === 'LIBRARY_FOLDER_RESERVED', r.body);
  const reservedDir = join(media, '.nexora-unclassified');
  const aliasDir = join(media, 'atalho-reservado');
  symlinkSync(reservedDir, aliasDir, 'junction');
  for (const [label, target] of [['direta', reservedDir], ['por alias', aliasDir]]) {
    const res = await call('POST', '/api/storage/locations', { cookie: admin, body: { name: `Reservado ${label}`, path: target } });
    check(`pasta reservada como local (${label}): 409`, res.status === 409 && res.body.error.code === 'STORAGE_PATH_RESERVED', res.body);
  }
  r = await call('POST', '/api/libraries', { cookie: admin, body: { name: 'Invasora por alias', type: 'MIXED', folders: [{ storageLocationId: disk.id, path: 'atalho-reservado' }] } });
  check('pasta reservada por alias é recusada', r.status === 409 && r.body.error.code === 'LIBRARY_FOLDER_RESERVED', r.body);
  rmSync(aliasDir, { recursive: false, force: true });

  // ---------- mover, editar em lote e transferir ----------
  const filesOf = async (id) => (await call('GET', `/api/media/${id}`, { cookie: admin })).body.versions.map((v) => v.file.id);
  const rowsOf = () => db.mediaFile.findMany({ where: { version: { mediaItemId: personalId } }, select: { id: true, relativePath: true, versionId: true } });
  const beforeRows = await rowsOf();
  await call('PUT', '/api/progress', { cookie: admin, body: { playableType: 'MEDIA_ITEM', playableId: personalId, positionSeconds: 5, durationSeconds: 20 } });
  check('mover exige library.manage', (await call('POST', '/api/libraries/move', { cookie: user, body: { mediaItemIds: [personalId], libraryId: unclassified.id } })).status === 403);
  r = await call('POST', '/api/libraries/move', { cookie: admin, body: { mediaItemIds: [personalId], libraryId: libs.Filmes.id } });
  check('mover obra', r.status === 200 && r.body.moved === 1, r.body);
  check('movida: mesmos arquivos e caminhos', JSON.stringify(await rowsOf()) === JSON.stringify(beforeRows) && (await filesOf(personalId)).length === beforeRows.length);
  check('movida: acesso segue o destino', (await call('GET', `/api/media/${personalId}`, { cookie: user })).status === 404);
  await scan(unclassified.id);
  await scan(libs.Filmes.id);
  detail = (await call('GET', `/api/media/${personalId}`, { cookie: admin })).body;
  check('rescan preserva obra movida e progresso', detail.libraryId === libs.Filmes.id && detail.availability === 'AVAILABLE' && detail.progress?.positionSeconds === 5 && (await db.mediaFile.count({ where: { relativePath: beforeRows[0].relativePath } })) === 1, detail);
  check('biblioteca incompatível: 409', (await call('POST', '/api/libraries/move', { cookie: admin, body: { mediaItemIds: [personalId], libraryId: libs['Séries'].id } })).body.error.code === 'LIBRARY_TYPE_MISMATCH');

  r = await call('PATCH', '/api/libraries/batch', { cookie: admin, body: { mediaItemIds: [personalId], year: 2001, contentRating: 'L', overview: null } });
  detail = (await call('GET', `/api/media/${personalId}`, { cookie: admin })).body;
  check('editar em lote', r.status === 200 && r.body.updated === 1 && detail.year === 2001 && detail.contentRating === 'L' && detail.lockedFields.includes('year'), [r.body, detail]);
  check('lote exige edit_metadata', (await call('PATCH', '/api/libraries/batch', { cookie: user, body: { mediaItemIds: [personalId], year: 2000 } })).status === 403);

  const temporary = (await call('POST', '/api/libraries', { cookie: admin, body: { name: 'Temporaria', type: 'MIXED' } })).body;
  const extra = makeVideo(join(sources, 'aniversario da vila.mp4'));
  url = await sendWhole(extra, { filename: 'aniversario da vila.mp4', libraryId: temporary.id });
  state = await settled(url);
  check('biblioteca sem pastas e sem autoOrganize recebe o envio', state.status === 'COMPLETED' && state.libraryId === temporary.id && !!state.processing?.mediaItemId && !state.processing.inboxFileId, state);
  const extraId = state.processing.mediaItemId;
  r = await call('DELETE', `/api/libraries/${temporary.id}`, { cookie: admin });
  check('não vazia sem transferTo: 409', r.body.error.code === 'LIBRARY_NOT_EMPTY', r.body);
  r = await call('DELETE', `/api/libraries/${temporary.id}?transferTo=${libs.Filmes.id}`, { cookie: admin });
  await scan(libs.Filmes.id);
  const extraPlay = (await call('GET', `/api/media/${extraId}/playback`, { cookie: admin })).body;
  check('excluir transferindo mantém a obra reproduzível', r.status === 204 && (await db.library.count({ where: { id: temporary.id } })) === 0 && (await call('GET', extraPlay.streamUrl, { cookie: admin })).buffer.equals(extra), r.body);

  // ---------- upgrade de instalação configurada ----------
  let duplicated = false;
  try {
    await db.library.create({ data: { name: 'x', slug: 'x-sistema', type: 'MIXED', isSystem: true } });
  } catch {
    duplicated = true;
  }
  check('índice garante uma única biblioteca de sistema', duplicated);
  await stop(api);
  await db.mediaItem.updateMany({ where: { libraryId: unclassified.id }, data: { libraryId: libs.Filmes.id } });
  await db.library.delete({ where: { id: unclassified.id } });
  api = start('apps/api/dist/main.js');
  await until('API', async () => (await call('GET', '/api/health')).status === 200);
  await until('recriação', async () => (await db.library.count({ where: { isSystem: true } })) === 1);
  await stop(api);
  api = start('apps/api/dist/main.js');
  await until('API', async () => (await call('GET', '/api/health')).status === 200);
  await sleep(1500);
  const after = (await libraryList(admin)).filter((l) => l.isSystem);
  check('após upgrade: recriada uma vez, reutilizando local e pasta', after.length === 1 && after[0].folderCount === 1 && (await db.storageLocation.count()) === 1, after);

  // ---------- TMDB (simulado) ----------
  await tmdbScenario({
    call,
    databaseUrl,
    check,
    until,
    db,
    idle,
    settled,
    sendWhole,
    libs,
    configDir,
    cacheDir: cache,
    fake: fakeTmdb,
    logs: () => logs,
    cookies: { admin, user, guest },
    makeVideo: (name) => makeVideo(join(sources, name), { pattern: 'testsrc2', size: name.includes('2160p') ? '960x540' : '640x360' }),
    restartApi: async (overrides) => {
      await stop(api);
      api = start('apps/api/dist/main.js', overrides);
      await until('API', async () => (await call('GET', '/api/health')).status === 200);
    },
  });

  // ---------- TVmaze (simulado) ----------
  await tvmazeScenario({
    call,
    check,
    until,
    db,
    idle,
    settled,
    sendWhole,
    libs,
    sources,
    cacheDir: cache,
    tvmaze: fakeTvmaze,
    cookies: { admin, user, guest },
    makeVideo: (name) => makeVideo(join(sources, name), { pattern: 'testsrc2' }),
    age: old,
    sizeOf: (path) => readFileSync(path).length,
    restartApi: async (overrides) => {
      await stop(api);
      api = start('apps/api/dist/main.js', overrides);
      await until('API', async () => (await call('GET', '/api/health')).status === 200);
    },
  });

  // ---------- motor de metadados (provedores simulados) ----------
  await metadataScenario({
    call,
    check,
    until,
    db,
    idle,
    settled,
    sendWhole,
    libs,
    cacheDir: cache,
    metadata: fakeMetadata,
    cookies: { admin, user, guest },
    makeVideo: (name) => makeVideo(join(sources, name), { pattern: 'testsrc2' }),
    stopWorker: () => stop(worker),
    startWorker: () => (worker = start('apps/worker/dist/main.js')),
    restartApi: async (overrides) => {
      await stop(api);
      api = start('apps/api/dist/main.js', overrides);
      await until('API', async () => (await call('GET', '/api/health')).status === 200);
    },
  });

  // ---------- instalação nova sem local nem biblioteca ----------
  await stop(worker);
  await stop(api);
  await wipeDatabase();
  migrate(['migrate', 'deploy', '--schema', join(prismaDir, 'schema.prisma')]);
  await redis.flushdb();
  const freshMedia = join(work, 'media-nova');
  const freshUploads = join(work, 'uploads-novos');
  for (const dir of [freshMedia, freshUploads]) mkdirSync(dir, { recursive: true });
  Object.assign(env, { NEXORA_MEDIA_ROOTS: freshMedia, NEXORA_UPLOADS_DIR: freshUploads });
  api = start('apps/api/dist/main.js');
  await until('API', async () => (await call('GET', '/api/health')).status === 200);
  worker = start('apps/worker/dist/main.js');
  const quick = await call('POST', '/api/setup', { body: { language: 'pt-BR', serverName: 'Nova', admin: { name: 'Admin', email: 'novo@teste.local', password: `t1-${randomBytes(18).toString('base64url')}` } } });
  admin = quick.headers.get('set-cookie').split(';')[0];
  const only = await libraryList(admin);
  check('setup rápido: só Não classificados, já com pasta', quick.status === 201 && only.length === 1 && only[0].isSystem && only[0].folderCount === 1, only);
  const first2 = makeVideo(join(sources, 'primeiro envio.mp4'));
  url = await sendWhole(first2, { filename: 'primeiro envio.mp4' });
  state = await settled(url);
  const firstPlay = (await call('GET', `/api/media/${state.processing?.mediaItemId}/playback`, { cookie: admin })).body;
  check('instalação nova recebe e reproduz', state.status === 'COMPLETED' && (await call('GET', firstPlay.streamUrl, { cookie: admin })).buffer.equals(first2), state);

  await artworkOf(state.processing.mediaItemId);
  await idle();
  check('nenhuma miniatura falhou', !/Miniatura n.o (gerada|enfileirada)/.test(logs), logs.split('\n').filter((l) => /Miniatura/.test(l)).slice(0, 5));
  check('logs sem erros 500', !/\[Exceptions\]|ERROR .*Exceptions/.test(logs), logs.split('\n').filter((l) => /Exceptions/.test(l)).slice(0, 5));
} catch (error) {
  failures.push('execução interrompida');
  console.error(error);
} finally {
  if (failures.length) console.log(logs.split('\n').filter((l) => /error|warn/i.test(l)).slice(-25).join('\n'));
  await stop(worker);
  await stop(api);
  await wipeDatabase().catch(() => undefined);
  await db.$disconnect();
  await redis.flushdb();
  redis.disconnect();
  fakeTmdb.close();
  fakeTvmaze.close();
  fakeMetadata.close();
  rmSync(work, { recursive: true, force: true });
  console.log(`\n${passed} verificações OK, ${failures.length} falhas${failures.length ? `: ${failures.join(' | ')}` : ''}`);
  process.exit(failures.length ? 1 : 0);
}
