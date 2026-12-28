// Instalação limpa e isolada com Docker Compose: um projeto (-p), volumes e pasta de dados por
// versão e nome. Nunca lê o .env do repositório nem usa ./data, e não remove nada.
//   node scripts/compose-fresh.mjs up|status|stop --name <nome> [--port 8586]
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkName } from './local-beta-lib.mjs';

const root = resolve(import.meta.dirname, '..');
const KIND = 'nexora-compose-profile';

export function projectName(version, name) {
  return `nexora-${version.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${checkName(name)}`;
}

/** Cria (ou reabre) o perfil. `hasResources` consulta o Docker antes da primeira criação. */
export function prepareComposeProfile({ base, name, version, port, hasResources }) {
  const project = projectName(version, name);
  const dir = join(base, project);
  const envFile = join(dir, 'compose.env');
  const marker = join(dir, 'profile.json');
  if (existsSync(dir)) {
    const data = existsSync(marker) ? JSON.parse(readFileSync(marker, 'utf8')) : null;
    if (data?.kind !== KIND || data.project !== project) throw new Error(`Pasta sem marcador válido: ${dir}`);
    if (port && port !== data.port) throw new Error(`Este perfil usa a porta ${data.port}.`);
    return { dir, envFile, project, port: data.port, reused: true };
  }
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 8585) {
    throw new Error('Informe --port entre 1024 e 65535, diferente de 8585.');
  }
  if (hasResources(project)) throw new Error(`Contêineres ou volumes do projeto ${project} já existem.`);
  mkdirSync(base, { recursive: true });
  mkdirSync(dir);
  mkdirSync(join(dir, 'data'));
  const secret = () => randomBytes(32).toString('hex');
  writeFileSync(
    envFile,
    [
      `POSTGRES_PASSWORD=${secret()}`,
      `REDIS_PASSWORD=${secret()}`,
      'NEXORA_BIND_ADDRESS=127.0.0.1',
      `NEXORA_PORT=${port}`,
      `NEXORA_DATA_PATH='${dir.replaceAll('\\', '/')}/data'`,
      `NEXORA_LOCAL_IMAGE=${project}:local`,
      '',
    ].join('\n'),
    { mode: 0o600, flag: 'wx' },
  );
  writeFileSync(marker, JSON.stringify({ kind: KIND, project, version, port }, null, 2), { flag: 'wx' });
  return { dir, envFile, project, port, reused: false };
}

export function composeArgs(profile, command) {
  return ['compose', '-p', profile.project, '--env-file', profile.envFile, '-f', join(root, 'compose.yaml'), ...command];
}

/** O shell tem precedência sobre --env-file: remove tudo que o compose.yaml interpola. */
export function composeEnv(source = process.env) {
  const interpolated = new Set(
    [...readFileSync(join(root, 'compose.yaml'), 'utf8').matchAll(/(?<!\$)\$\{([A-Z0-9_]+)/g)].map((m) => m[1]),
  );
  return Object.fromEntries(
    Object.entries(source).filter(([key]) => !interpolated.has(key) && !key.startsWith('COMPOSE_')),
  );
}

function docker(args, options = {}) {
  const result = spawnSync('docker', args, { cwd: root, env: composeEnv(), encoding: 'utf8', ...options });
  if (result.error?.code === 'ENOENT') {
    throw new Error('Docker não está instalado nesta máquina. Sem Docker, use: node scripts/local-beta.mjs');
  }
  if (result.status !== 0) throw new Error(`docker ${args[0]} falhou (código ${result.status}). ${result.stderr ?? ''}`);
  return result.stdout ?? '';
}

function hasResources(project) {
  const filter = ['--filter', `label=com.docker.compose.project=${project}`];
  return Boolean(docker(['ps', '-aq', ...filter]).trim() || docker(['volume', 'ls', '-q', ...filter]).trim());
}

function main(argv) {
  const [command, ...rest] = argv;
  const commands = { up: ['up', '-d', '--build'], status: ['ps'], stop: ['stop'] };
  const options = {};
  for (let i = 0; i < rest.length; i += 2) options[rest[i]] = rest[i + 1];
  if (!commands[command] || Object.keys(options).some((key) => !['--name', '--port'].includes(key))) {
    throw new Error('Uso: node scripts/compose-fresh.mjs up|status|stop --name <nome> [--port 8586]');
  }
  docker(['compose', 'version']);
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const base = join(root, '.tmp', 'compose');
  const name = options['--name'];
  if (command !== 'up' && !existsSync(join(base, projectName(version, name)))) throw new Error('Perfil inexistente.');
  const port = options['--port'] ? Number(options['--port']) : undefined;
  const profile = prepareComposeProfile({ base, name, version, port, hasResources });
  docker(composeArgs(profile, commands[command]), { stdio: 'inherit' });
  console.log(`Projeto ${profile.project}: http://127.0.0.1:${profile.port} (dados em ${join(profile.dir, 'data')})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
