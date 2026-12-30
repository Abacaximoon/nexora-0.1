// Dono dos processos de um perfil. Iniciado por local-beta.mjs fora do shell (WMI); não use direto.
// O named pipe com o id do perfil serve de trava e de canal de status/parada.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, createWriteStream, existsSync, openSync, unlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { appEnv, loadProfile, localHost, redisConf, systemEnv } from './local-beta-lib.mjs';
import { pipeName, portInUse, toolPaths } from './local-beta-tools.mjs';

const root = resolve(import.meta.dirname, '..');
const [profiles, name, id, toolsBase] = process.argv.slice(2);
const profile = loadProfile(profiles, name);
if (profile?.id !== id) process.exit(1);

const { dir, ports, secrets } = profile;
// Recebida do launcher: o WMI não repassa NEXORA_TOOLS_DIR.
const tools = toolPaths(toolsBase);
const logs = join(dir, 'logs');
const pgData = join(dir, 'pgdata');
const redisDir = join(dir, 'redis');
const env = appEnv(profile, tools);
const state = { id, pid: process.pid, state: 'starting', step: 'inicializando', error: null, pids: {} };
const children = {};
let stopping = null;

const log = (message) => appendFileSync(join(logs, 'supervisor.log'), `${new Date().toISOString()} ${message}\n`);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const step = (text) => {
  state.step = text;
  log(text);
};

/** Executa uma ferramenta até o fim; a saída vai para o log (senhas só por ambiente ou arquivo). */
function run(exe, args, { extraEnv = {}, logFile = 'setup.log', capture = false } = {}) {
  const fd = openSync(join(logs, logFile), 'a');
  try {
    const result = spawnSync(exe, args, {
      cwd: root,
      env: { ...env, ...extraEnv },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 180_000,
      stdio: ['ignore', capture ? 'pipe' : fd, fd],
    });
    if (result.status !== 0) throw new Error(`${exe.split('\\').pop()} falhou; veja logs/${logFile}`);
    return result.stdout ?? '';
  } finally {
    closeSync(fd);
  }
}

function launch(label, exe, args, options) {
  const output = createWriteStream(join(logs, `${label}.log`), { flags: 'a' });
  const child = spawn(exe, args, { windowsHide: true, ...options });
  child.tail = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (data) => {
      output.write(data);
      child.tail = (child.tail + data).slice(-4000);
    });
  }
  child.done = new Promise((done) => {
    child.once('exit', done);
    child.once('error', done);
  }).then(() => {
    child.exited = true;
    delete state.pids[label];
    if (!stopping) void shutdown(`${label} encerrou inesperadamente; veja logs/${label}.log`);
  });
  children[label] = child;
  state.pids[label] = child.pid;
  return child;
}

const app = (label) =>
  launch(label, tools.node, [
    '--import', pathToFileURL(join(import.meta.dirname, 'local-beta-shutdown.mjs')).href,
    join(root, `apps/${label}/dist/main.js`),
  ], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });

async function until(label, check, timeout = 90_000) {
  const end = Date.now() + timeout;
  while (!stopping) {
    if (await check().catch(() => false)) return;
    if (Date.now() > end) throw new Error(`Tempo esgotado: ${label}`);
    await sleep(300);
  }
  throw new Error('Encerrado durante a inicialização');
}

const redisCli = (...args) =>
  spawnSync(tools.redisCli, ['-h', '127.0.0.1', '-p', String(ports.redis), ...args], {
    env: { ...systemEnv(), REDISCLI_AUTH: secrets.redis },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10_000,
  });

const pgRunning = () =>
  existsSync(join(pgData, 'postmaster.pid')) &&
  spawnSync(tools.pg('pg_ctl'), ['-D', pgData, 'status'], { env, windowsHide: true, stdio: 'ignore' }).status === 0;

async function start() {
  // Restos de um supervisor morto à força. Só o que é comprovadamente deste perfil: o cluster pelo
  // diretório de dados e o Redis pela senha aleatória (um Redis alheio não a tem configurada).
  if (pgRunning()) {
    step('encerrando PostgreSQL órfão deste perfil');
    spawnSync(tools.pg('pg_ctl'), ['-D', pgData, '-m', 'fast', '-w', 'stop'], { env, windowsHide: true, stdio: 'ignore' });
  }
  if (redisCli('config', 'get', 'requirepass').stdout?.includes(secrets.redis)) {
    step('encerrando Redis órfão deste perfil');
    redisCli('shutdown');
    await sleep(1000);
  }
  for (const [label, port] of Object.entries(ports)) {
    if (await portInUse(port, label === 'api' ? profile.host : '127.0.0.1')) throw new Error(`A porta ${port} (${label}) já está em uso por outro processo.`);
  }

  if (!existsSync(join(pgData, 'PG_VERSION'))) {
    step('criando o cluster PostgreSQL');
    const passwordFile = join(dir, 'config', 'pwfile');
    writeFileSync(passwordFile, `${secrets.postgres}\n`, { mode: 0o600 });
    try {
      run(tools.pg('initdb'), ['-D', pgData, '-U', 'nexora', `--pwfile=${passwordFile}`,
        '--auth=scram-sha-256', '-E', 'UTF8', '--no-locale']);
    } finally {
      unlinkSync(passwordFile);
    }
  }

  step('iniciando PostgreSQL');
  // pg_ctl não pode herdar um pipe: o servidor o manteria aberto e a chamada nunca terminaria.
  const pgCtl = spawnSync(tools.pg('pg_ctl'), ['-D', pgData, '-l', join(logs, 'postgres.log'),
    '-o', `-p ${ports.pg} -h 127.0.0.1`, '-w', '-t', '60', 'start'],
  { env, windowsHide: true, stdio: 'ignore', timeout: 90_000 });
  if (pgCtl.status !== 0) throw new Error('PostgreSQL não iniciou; veja logs/postgres.log');

  step('iniciando Redis');
  writeFileSync(join(redisDir, 'redis.conf'), redisConf(profile), { mode: 0o600 });
  launch('redis', tools.redisServer, ['redis.conf'], { cwd: redisDir, env: systemEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
  await until('Redis', async () => redisCli('ping').stdout?.includes('PONG'));

  step('criando o banco e aplicando migrações');
  const pgEnv = { PGPASSWORD: secrets.postgres };
  const connection = ['-h', '127.0.0.1', '-p', String(ports.pg), '-U', 'nexora'];
  const exists = run(tools.pg('psql'), [...connection, '-d', 'postgres', '-tAc',
    "SELECT 1 FROM pg_database WHERE datname = 'nexora'"], { extraEnv: pgEnv, capture: true });
  if (exists.trim() !== '1') run(tools.pg('createdb'), [...connection, 'nexora'], { extraEnv: pgEnv });
  run(tools.node, [join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy',
    '--schema', join(root, 'packages/database/prisma/schema.prisma')]);

  step('iniciando a API');
  app('api');
  await until('health da API', async () => {
    const response = await fetch(`http://${localHost(profile)}:${ports.api}/api/health`, { signal: AbortSignal.timeout(3000) });
    const body = await response.json();
    return response.ok && body.status === 'ok' && body.version === profile.version && !children.api.exited;
  });

  step('iniciando o worker');
  const worker = app('worker');
  await until('worker pronto', async () => worker.tail.includes('Worker pronto'));

  state.state = 'ready';
  step('pronto');
}

async function stopApp(label) {
  const child = children[label];
  if (!child || child.exited) return;
  if (child.connected) child.send('shutdown', () => undefined);
  const timer = setTimeout(() => child.kill(), 30_000);
  await child.done;
  clearTimeout(timer);
}

function shutdown(error = null) {
  stopping ??= (async () => {
    state.state = 'stopping';
    state.error = error;
    log(error ? `falha: ${error}` : 'parando');
    await stopApp('worker');
    await stopApp('api');
    const redis = children.redis;
    if (redis && !redis.exited) {
      redisCli('shutdown');
      const timer = setTimeout(() => redis.kill(), 15_000);
      await redis.done;
      clearTimeout(timer);
    }
    // Só o cluster deste perfil: pg_ctl localiza o processo pelo diretório de dados.
    if (pgRunning()) {
      spawnSync(tools.pg('pg_ctl'), ['-D', pgData, '-m', 'fast', '-w', 'stop'], { env, windowsHide: true, stdio: 'ignore' });
    }
    state.state = error ? 'failed' : 'stopped';
    state.pids = {};
    log(state.state);
    writeFileSync(join(dir, 'last-state.json'), JSON.stringify(state, null, 2));
    // Dá tempo para quem está acompanhando ler o estado final antes do pipe fechar.
    setTimeout(() => process.exit(error ? 1 : 0), 2000);
  })();
  return stopping;
}

process.on('uncaughtException', (error) => void shutdown(error.message));
process.on('unhandledRejection', (error) => void shutdown(String(error?.message ?? error)));

const server = net.createServer((socket) => {
  socket.on('error', () => undefined);
  socket.once('data', (data) => {
    if (data.toString().trim() === `stop ${id}`) void shutdown();
    socket.end(JSON.stringify(state));
  });
});
// Falha se outro supervisor deste perfil já estiver ativo.
server.once('error', () => process.exit(2));
server.listen(pipeName(id), () => {
  log(`supervisor ${process.pid} em ${dirname(dir)}`);
  start().catch((error) => shutdown(error.message));
});
