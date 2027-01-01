// Contêiner único: PostgreSQL, Redis, API e processamento sob um só supervisor.
// "node unico.mjs" supervisiona; "nexora-ctl pausar|retomar|saude" conversa com ele por arquivos.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PGDATA = '/var/lib/postgresql/data';
const PGBIN = '/usr/lib/postgresql/17/bin';
const SOCKET = '/var/run/postgresql';
const HBA = '/usr/local/lib/nexora/pg_hba.conf';
// No cache, e não no /config: a restauração troca o conteúdo de /config com o app pausado.
const PAUSE = '/cache/.nexora-pausado';
const RUN = '/run/nexora';
const STATE = `${RUN}/estado`;
const OWNER = join(PGDATA, 'nexora.owner');
export const OPENING = 'abrindo';
// Dentro do contêiner, porta e pastas são fixas: são as que o compose publica e monta. Um .env da
// instalação antiga ou de desenvolvimento não pode mudá-las (o app sumiria ou gravaria fora dos volumes).
const PORT = '8585';
const FIXED = {
  NODE_ENV: 'production',
  NEXORA_PORT: PORT,
  NEXORA_HOST: '0.0.0.0',
  NEXORA_MEDIA_ROOTS: '/media',
  NEXORA_UPLOADS_DIR: '/uploads',
  NEXORA_CACHE_DIR: '/cache',
  NEXORA_CONFIG_DIR: '/config',
};

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const log = (message) => console.log(`[nexora] ${message}`);
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

/** Momento em que o PostgreSQL subiu, gravado por ele na terceira linha do postmaster.pid. */
export const startStamp = (pidFile) => pidFile.split('\n')[2]?.trim() ?? '';

/**
 * Um banco que não foi desligado pode estar aberto por outro contêiner (o "postgres" da instalação
 * antiga). Dois servidores nos mesmos arquivos os corrompem, e o PID não serve de prova entre
 * contêineres. Só seguimos se o último a subir o banco foi este supervisor.
 *
 * "owner" guarda a última partida nossa e, enquanto outra está em curso, a marca OPENING e o atalho
 * usado só por ela para chegar ao banco. Um servidor ligado sempre tem postmaster.pid: sem ele, a marca
 * prova que a queda foi na nossa partida. Com ele, prova o atalho, que o PostgreSQL grava na segunda
 * linha ao criar o arquivo: nenhum outro servidor teria como escrever esse caminho.
 */
export function mayOpen({ state, pidFile, owner, assume }) {
  if (assume || /^shut down( in recovery)?$/.test(state)) return true;
  const stamp = startStamp(pidFile);
  const [known = '', phase, link] = owner.trimEnd().split('\n');
  if (phase === OPENING && (pidFile === '' || (link && pidFile.split('\n')[1] === link))) return true;
  return stamp !== '' && stamp === known.trim();
}

/** Atalho inédito para a pasta do banco: identifica esta partida no postmaster.pid. */
export function linkForStart(target, dir) {
  for (const name of readdirSync(dir)) if (name.startsWith('banco-')) unlinkSync(join(dir, name));
  const link = join(dir, `banco-${randomUUID()}`);
  symlinkSync(target, link);
  return link;
}

/** Espera o conteúdo de um arquivo chegar ao disco. */
function syncFile(path) {
  const fd = openSync(path, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Grava de forma que uma queda de energia deixe o conteúdo antigo ou o novo, nunca um pedaço. */
export function writeDurable(file, content) {
  const sync = (path, flags, write) => {
    const fd = openSync(path, flags);
    try {
      if (write) writeFileSync(fd, content);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  };
  sync(`${file}.novo`, 'w', true);
  renameSync(`${file}.novo`, file);
  sync(dirname(file), 'r', false);
}

export function childEnv(source = process.env) {
  const env = {
    ...source,
    ...FIXED,
    DATABASE_URL: `postgresql://nexora@localhost/nexora?host=${SOCKET}&schema=public`,
    REDIS_URL: 'redis://127.0.0.1:6379',
  };
  // Sobras do .env da instalação em quatro serviços: o contêiner único não usa senhas.
  delete env.POSTGRES_PASSWORD;
  delete env.REDIS_PASSWORD;
  return env;
}

/** Como "user", sem permissões herdadas e sem poder ganhar outras. */
const asUser = (user, command) => ['setpriv', [`--reuid=${user}`, '--regid=' + user, '--clear-groups', '--no-new-privs', '--', ...command]];

const children = new Map();
let stopping = false;

function start(name, user, command, env = childEnv()) {
  const child = spawn(...asUser(user, command), { env, stdio: 'inherit' });
  const exited = new Promise((done) => child.once('exit', (code, signal) => done(signal ?? code)));
  child.once('error', (error) => log(`${name}: ${error.message}`));
  children.set(name, { child, exited });
  exited.then((result) => {
    if (children.get(name)?.child !== child) return;
    children.delete(name);
    log(`${name} encerrou (${result}).`);
    // O Docker reinicia o contêiner inteiro: mais simples e seguro que remendar um pedaço.
    shutdown(1);
  });
}

async function stop(name, signal = 'SIGTERM', timeout = 30_000) {
  const entry = children.get(name);
  if (!entry) return;
  children.delete(name);
  entry.child.kill(signal);
  const timer = setTimeout(() => entry.child.kill('SIGKILL'), timeout);
  await entry.exited;
  clearTimeout(timer);
}

async function shutdown(code) {
  if (stopping) return;
  stopping = true;
  await Promise.all([stop('processamento'), stop('api')]);
  await stop('redis', 'SIGTERM', 10_000);
  // SIGINT: desligamento "fast" do PostgreSQL, que desfaz as transações abertas e sai.
  await stop('postgres', 'SIGINT', 30_000);
  process.exit(code);
}

async function until(label, check, seconds, interval = 500) {
  for (let i = 0; i < (seconds * 1000) / interval; i++) {
    if (stopping) throw new Error('parando');
    if (await check()) return;
    await sleep(interval);
  }
  throw new Error(`Tempo esgotado: ${label}`);
}

const ok = (command, args) => spawnSync(command, args, { stdio: 'ignore' }).status === 0;
const healthy = async () => {
  try {
    return (await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
};
const query = (database, sql) =>
  execFileSync('psql', ['-h', SOCKET, '-U', 'nexora', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc', sql], {
    encoding: 'utf8',
  }).trim();

async function startDatabase() {
  execFileSync('chown', ['postgres:postgres', PGDATA, SOCKET]);
  execFileSync('chmod', ['700', PGDATA]);
  const version = read(join(PGDATA, 'PG_VERSION')).trim();
  if (!version) {
    log('Criando o banco de dados...');
    const [command, args] = asUser('postgres', [
      `${PGBIN}/initdb`, '-D', PGDATA, '-U', 'nexora', '-E', 'UTF8', '--locale=en_US.utf8',
      '--auth-local=trust', '--auth-host=reject',
    ]);
    execFileSync(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  } else {
    if (version !== '17') throw new Error(`O banco é do PostgreSQL ${version} e esta imagem usa o 17.`);
    const control = execFileSync(`${PGBIN}/pg_controldata`, [PGDATA], { env: { ...process.env, LC_ALL: 'C' }, encoding: 'utf8' });
    const state = control.match(/^Database cluster state:\s+(.+)$/m)?.[1].trim() ?? '';
    const pidFile = read(join(PGDATA, 'postmaster.pid'));
    if (!mayOpen({ state, pidFile, owner: read(OWNER), assume: process.env.NEXORA_ASSUMIR_BANCO === 'sim' })) {
      throw new Error(
        `O banco não foi desligado corretamente (estado "${state}") e pode estar aberto por outro contêiner.\n` +
          'Pare a instalação antiga (Stop no Dockge ou "docker compose down") e suba de novo.\n' +
          'Se ela quebrou em vez de parar, ligue-a e pare-a mais uma vez. Só se tiver certeza de que nenhum outro\n' +
          'PostgreSQL usa este volume, defina NEXORA_ASSUMIR_BANCO=sim para uma única partida.',
      );
    }
  }
  // O PID de um contêiner anterior pode coincidir com um processo daqui.
  const pidPath = join(PGDATA, 'postmaster.pid');
  const link = linkForStart(PGDATA, RUN);
  writeDurable(OWNER, `${startStamp(read(pidPath))}\n${OPENING}\n${link}\n`);
  rmSync(pidPath, { force: true });
  start('postgres', 'postgres', [
    `${PGBIN}/postgres`, '-D', link, '-k', SOCKET, '-c', 'listen_addresses=', '-c', `hba_file=${HBA}`,
  ]);
  // A marca de partida só sai quando o banco responde. Até lá, uma queda ou uma recuperação que falha (e
  // apaga o postmaster.pid) não pode fazer a próxima partida recusar o próprio banco.
  await until('PostgreSQL', () => ok('pg_isready', ['-q', '-h', SOCKET, '-U', 'nexora', '-d', 'postgres']), 120);
  // Antes de trocar a marca: o registro novo não pode chegar ao disco com o postmaster.pid ainda vazio.
  syncFile(pidPath);
  writeDurable(OWNER, `${startStamp(read(pidPath))}\n`);
  if (query('postgres', "SELECT 1 FROM pg_database WHERE datname = 'nexora'") !== '1') {
    query('postgres', 'CREATE DATABASE nexora');
  }
}

async function startApp() {
  const migrate = spawnSync(
    ...asUser('nexora', [
      'node', '/app/node_modules/prisma/build/index.js', 'migrate', 'deploy',
      '--schema', '/app/packages/database/prisma/schema.prisma',
    ]),
    { env: childEnv(), stdio: 'inherit' },
  );
  if (migrate.status !== 0) throw new Error('A atualização do banco falhou.');
  start('api', 'nexora', ['node', '/app/apps/api/dist/main.js']);
  await until('API', healthy, 180);
  start('processamento', 'nexora', ['node', '/app/apps/worker/dist/main.js']);
  // Só conta como ativo se o processamento não cair logo de cara: a restauração descarta o estado
  // anterior assim que este supervisor se declara ativo.
  await sleep(10_000);
  if (stopping) throw new Error('parando');
}

async function supervise() {
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => shutdown(0));
  mkdirSync(RUN, { recursive: true });
  rmSync(STATE, { force: true });
  mkdirSync('/cache/redis', { recursive: true });
  execFileSync('chown', ['-R', 'nexora:nexora', '/cache/redis']);
  await startDatabase();
  start('redis', 'nexora', [
    'redis-server', '--bind', '127.0.0.1', '--port', '6379', '--dir', '/cache/redis',
    '--appendonly', 'yes', '--maxmemory-policy', 'noeviction', '--save', '',
  ]);
  await until('Redis', () => ok('redis-cli', ['ping']), 60);

  let state = '';
  while (!stopping) {
    const wanted = existsSync(PAUSE) ? 'pausado' : 'ativo';
    if (wanted !== state) {
      if (wanted === 'ativo') await startApp();
      else {
        await Promise.all([stop('processamento'), stop('api')]);
        log('App pausado para cópia ou restauração. Se nenhuma estiver rodando: docker compose exec nexora nexora-ctl retomar');
      }
      state = wanted;
      writeFileSync(STATE, state);
    }
    await sleep(500);
  }
}

async function control(command) {
  if (command === 'saude') {
    // Sem supervisor (contêiner "api" ou "worker" da instalação antiga) não há o que conferir aqui:
    // o compose antigo tem os próprios testes, e sem eles o contêiner não pode aparecer como doente.
    if (!existsSync(RUN)) process.exit(0);
    const fine = existsSync(PAUSE) ? ok('pg_isready', ['-q', '-h', SOCKET]) : (await healthy()) && read(STATE) === 'ativo';
    process.exit(fine ? 0 : 1);
  }
  if (command === 'estado') return console.log(existsSync(PAUSE) ? 'pausado' : 'ativo');
  if (command !== 'pausar' && command !== 'retomar') throw new Error('Uso: nexora-ctl pausar|retomar|estado|saude');
  const wanted = command === 'pausar' ? 'pausado' : 'ativo';
  if (command === 'pausar') writeFileSync(PAUSE, '');
  else rmSync(PAUSE, { force: true });
  await until(command, () => read(STATE) === wanted, 240);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  (command ? control(command) : supervise()).catch(async (error) => {
    if (!stopping) console.error(`[nexora] ${error.message}`);
    if (command) process.exit(1);
    await shutdown(1);
  });
}
