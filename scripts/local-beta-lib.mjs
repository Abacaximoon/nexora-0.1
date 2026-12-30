// Regras do launcher local: perfis isolados, proteção de dono e ambiente da aplicação.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { basename, dirname, join, resolve } from 'node:path';

const KIND = 'nexora-local-profile';
const OWNER_FILE = '.nexora-owner.json';
/** 8585 (Beta 1), PostgreSQL e Redis do desenvolvimento. */
const RESERVED_PORTS = [8585, 5432, 6379];
export const USAGE = `Uso: node scripts/local-beta.mjs start|stop|restart|status --name <perfil>
  [--port 8586] [--pg-port N] [--redis-port N] [--host 127.0.0.2] [--media-dir <...\\nexora-e2e-beta2*\\media | ...\\nexora-e2e-beta3-*\\media>]
  [--lan]  (sem valor: a API escuta em 0.0.0.0, acessível na rede local, sem TLS; o padrão é só esta máquina)`;

export function checkName(name) {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name ?? '') || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(name)) {
    throw new Error('Nome inválido: use a-z, 0-9 e hífen (até 40 caracteres).');
  }
  return name;
}

export function checkPorts(ports) {
  const values = [ports.api, ports.pg, ports.redis];
  for (const port of values) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || RESERVED_PORTS.includes(port)) {
      throw new Error(`Porta inválida ou reservada: ${port}`);
    }
  }
  if (new Set(values).size !== values.length) throw new Error('As portas da API, do PostgreSQL e do Redis devem diferir.');
}

/**
 * Endereços 127.x.x.x; com `lan`, também 0.0.0.0. Cookies separam por host (não por porta): outro IP
 * isola a sessão.
 */
export function checkHost(host, { lan = false } = {}) {
  if (lan && host === '0.0.0.0') return host;
  if (!isIPv4(host) || !host.startsWith('127.')) {
    throw new Error('--host aceita só endereços de loopback 127.x.x.x (0.0.0.0 apenas junto com --lan).');
  }
  return host;
}

/** Endereço para falar com a API a partir desta máquina: 0.0.0.0 serve para escutar, não para conectar. */
export const localHost = (profile) => (profile.lan ? '127.0.0.1' : profile.host);

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!['start', 'stop', 'restart', 'status'].includes(command)) throw new Error(USAGE);
  const flags = { '--name': 'name', '--media-dir': 'mediaDir', '--host': 'host', '--port': 'api', '--pg-port': 'pg', '--redis-port': 'redis' };
  const result = { command, name: undefined, ports: {}, mediaDir: undefined, host: undefined };
  for (let i = 0; i < rest.length; i += 2) {
    if (rest[i] === '--lan') {
      result.lan = true;
      i -= 1; // não consome valor
      continue;
    }
    const key = flags[rest[i]];
    const value = rest[i + 1];
    if (!key || value === undefined) throw new Error(USAGE);
    if (['name', 'mediaDir', 'host'].includes(key)) result[key] = value;
    else result.ports[key] = Number(value);
  }
  checkName(result.name);
  return result;
}

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

export function writeJson(file, data) {
  writeFileSync(`${file}.tmp`, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

const samePath = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();

function checkMediaDir(input) {
  const dir = resolve(input);
  if (basename(dir) !== 'media' || !/^nexora-e2e-beta(2[^\\/]*|3-[^\\/]+)$/.test(basename(dirname(dir)))) {
    throw new Error('--media-dir deve terminar em nexora-e2e-beta2*/media ou nexora-e2e-beta3-*/media.');
  }
  if (existsSync(join(dirname(dir), OWNER_FILE))) throw new Error('Essa pasta de mídia pertence a outro perfil.');
  if (existsSync(dir)) {
    if (!samePath(realpathSync.native(dir), join(realpathSync.native(dirname(dir)), 'media'))) {
      throw new Error('A pasta de mídia não pode ser um link ou junção.');
    }
    if (readdirSync(dir).length) throw new Error('A pasta de mídia de um perfil novo precisa estar vazia.');
  }
  return dir;
}

/** Carrega um perfil existente sem criar nada. */
export function loadProfile(profiles, name) {
  const dir = join(profiles, checkName(name));
  if (!existsSync(dir)) return null;
  const marker = join(dir, 'profile.json');
  const data = existsSync(marker) ? readJson(marker) : null;
  if (data?.kind !== KIND || data.name !== name || !/^[0-9a-f-]{36}$/.test(data.id)) {
    throw new Error(`A pasta ${dir} não tem marcador válido do launcher; nada foi alterado.`);
  }
  return { ...data, dir, secrets: readJson(join(dir, 'secrets.json')) };
}

/** Cria um perfil novo ou reabre o existente, sem nunca reaproveitar dados de outra origem. */
export function openProfile({ profiles, name, version, ports = {}, mediaDir, host, lan = false }) {
  const existing = loadProfile(profiles, name);
  if (existing) {
    if (existing.version !== version) {
      throw new Error(`O perfil é da versão ${existing.version}; a árvore é ${version}. Use outro --name.`);
    }
    for (const [key, value] of Object.entries(ports)) {
      if (value !== existing.ports[key]) throw new Error(`O perfil já usa a porta ${existing.ports[key]} (${key}).`);
    }
    if (lan && !existing.lan) {
      throw new Error(`O perfil é só local (${existing.host}) e não passa a usar --lan; crie outro --name.`);
    }
    // Perfil de rede local: --host 0.0.0.0 só vale junto de --lan, como na criação.
    if (host === '0.0.0.0') checkHost(host, { lan });
    if (host && host !== existing.host) throw new Error(`O perfil já usa o host ${existing.host}.`);
    if (mediaDir && !samePath(mediaDir, existing.mediaDir)) throw new Error('O perfil já usa outra pasta de mídia.');
    const owner = join(dirname(existing.mediaDir), OWNER_FILE);
    if (existing.externalMedia && (!existsSync(owner) || readJson(owner).id !== existing.id)) {
      throw new Error('A pasta de mídia não está mais marcada como deste perfil.');
    }
    return existing;
  }

  checkPorts(ports);
  const address = checkHost(host ?? (lan ? '0.0.0.0' : '127.0.0.1'), { lan });
  if (lan && address !== '0.0.0.0') throw new Error('--lan escuta em 0.0.0.0; não combine com outro --host.');
  const external = mediaDir ? checkMediaDir(mediaDir) : null;
  const dir = join(profiles, name);
  const id = randomUUID();
  const media = external ?? join(dir, 'media');
  mkdirSync(profiles, { recursive: true });
  mkdirSync(dir); // falha se outro processo criar o mesmo perfil
  for (const sub of ['uploads', 'cache', 'logs', 'config', 'redis']) mkdirSync(join(dir, sub));
  mkdirSync(media, { recursive: true });
  if (external) writeFileSync(join(dirname(media), OWNER_FILE), JSON.stringify({ id }), { flag: 'wx' });
  const secret = () => randomBytes(32).toString('hex');
  writeJson(join(dir, 'secrets.json'), { postgres: secret(), redis: secret() });
  // O marcador é o último: uma criação interrompida fica recusada em vez de meio aproveitada.
  writeJson(join(dir, 'profile.json'), {
    kind: KIND,
    id,
    name,
    version,
    host: address,
    ...(lan && { lan: true }),
    ports,
    mediaDir: media,
    externalMedia: Boolean(external),
  });
  return loadProfile(profiles, name);
}

export function redisConf(profile) {
  return [
    'bind 127.0.0.1',
    'protected-mode yes',
    `port ${profile.ports.redis}`,
    'dir ./',
    'appendonly yes',
    'maxmemory-policy noeviction',
    `requirepass ${profile.secrets.redis}`,
    '',
  ].join('\n');
}

const SYSTEM_KEYS = [
  'SystemRoot', 'SystemDrive', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA',
  'APPDATA', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'windir', 'USERNAME',
];

/** Variáveis mínimas do sistema: nada de NEXORA_*, PG* ou URLs herdadas do shell. */
export function systemEnv(source = process.env) {
  const env = Object.fromEntries(SYSTEM_KEYS.filter((key) => source[key]).map((key) => [key, source[key]]));
  const windows = source.SystemRoot ?? 'C:\\Windows';
  env.PATH = `${windows}\\System32;${windows};${windows}\\System32\\WindowsPowerShell\\v1.0`;
  return env;
}

/** Código fixo do perfil de rede local, mostrado pelo launcher: derivado, sem mudar perfis existentes. */
export const setupCode = (profile) =>
  createHash('sha256').update(`setup:${profile.secrets.redis}`).digest('hex').slice(0, 12).toUpperCase();

export function appEnv(profile, { ffmpeg, ffprobe, system = process.env }) {
  const { ports, secrets, dir } = profile;
  return {
    ...systemEnv(system),
    NODE_ENV: 'production',
    CHECKPOINT_DISABLE: '1',
    PRISMA_HIDE_UPDATE_MESSAGE: '1',
    POSTGRES_PASSWORD: secrets.postgres,
    REDIS_PASSWORD: secrets.redis,
    DATABASE_URL: `postgresql://nexora:${secrets.postgres}@127.0.0.1:${ports.pg}/nexora?schema=public`,
    REDIS_URL: `redis://:${secrets.redis}@127.0.0.1:${ports.redis}`,
    NEXORA_HOST: profile.host,
    NEXORA_PORT: String(ports.api),
    NEXORA_PUBLIC_URL: '',
    COOKIE_SECURE: 'false',
    SESSION_TTL_DAYS: '30',
    CORS_ORIGINS: '',
    TRUST_PROXY: '0',
    NEXORA_MEDIA_ROOTS: profile.mediaDir,
    NEXORA_UPLOADS_DIR: join(dir, 'uploads'),
    NEXORA_CACHE_DIR: join(dir, 'cache'),
    NEXORA_CONFIG_DIR: join(dir, 'config'),
    // Vazio de propósito: a credencial do TMDB de outra instalação nunca vaza para o perfil.
    NEXORA_TMDB_CREDENTIAL: '',
    NEXORA_MAX_UPLOAD_BYTES: String(200 * 1024 ** 3),
    NEXORA_USER_DAILY_UPLOAD_BYTES: '0',
    NEXORA_UPLOAD_EXPIRY_DAYS: '7',
    FFMPEG_PATH: ffmpeg,
    FFPROBE_PATH: ffprobe,
    WORKER_CONCURRENCY: '2',
    NEXORA_UPLOAD_RESERVE_BYTES: String(512 * 1024 ** 2),
    NEXORA_REQUEST_TIMEOUT_SECONDS: '21600',
    NEXORA_JOB_RETENTION_DAYS: '30',
    ARGON2_CONCURRENCY: '2',
    // O launcher é para avaliação e testes: oferece "Pular configuração" (com --lan, também à rede local).
    NEXORA_SETUP_SKIP: 'true',
    NEXORA_SETUP_CODE: profile.lan ? setupCode(profile) : 'off',
  };
}
