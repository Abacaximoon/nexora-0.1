import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { composeArgs, composeEnv, prepareComposeProfile, projectName } from './compose-fresh.mjs';

const root = resolve(import.meta.dirname, '..');
const compose = readFileSync(join(root, 'compose.yaml'), 'utf8').replaceAll('\r\n', '\n');

test('compose atende a rede local por padrão, com código de configuração e sem Swagger', () => {
  assert.match(compose, /"\$\{NEXORA_BIND_ADDRESS:-0\.0\.0\.0\}:\$\{NEXORA_PORT:-8585\}:8585"/);
  assert.match(compose, /NEXORA_HOST: 0\.0\.0\.0/);
  assert.match(compose, /^ {4}NEXORA_SETUP_CODE: \$\{NEXORA_SETUP_CODE:-\}$/m);
  assert.match(compose, /^ {4}NEXORA_API_DOCS: \$\{NEXORA_API_DOCS:-false\}$/m);
});

test('contêineres do Nexora só têm as permissões que o entrypoint usa', () => {
  assert.match(compose, /^ {2}cap_drop: \[ALL\]$/m);
  assert.match(compose, /^ {2}cap_add: \[CHOWN, DAC_OVERRIDE, FOWNER, KILL, SETGID, SETUID\]$/m);
  assert.match(compose, /^ {2}mem_limit: /m);
});

test('compose não oferece "Pular configuração" sem pedido explícito', () => {
  assert.match(compose, /^ {4}NEXORA_SETUP_SKIP: \$\{NEXORA_SETUP_SKIP:-false\}$/m);
});

test('compose preserva os 4 serviços e os volumes usados em upgrades', () => {
  const services = compose.split('\nservices:\n')[1].split('\nnetworks:\n')[0];
  assert.deepEqual(
    [...services.matchAll(/^ {2}([a-z-]+):$/gm)].map((match) => match[1]),
    ['nexora', 'nexora-worker', 'postgres', 'redis'],
  );
  assert.match(compose, /^name: nexora$/m);
  assert.match(compose, /\nvolumes:\n {2}config:\n {2}postgres-data:\n {2}redis-data:\n?$/);
  assert.match(compose, /\$\{NEXORA_DATA_PATH:-\.\/data\}\/media:\/media/);
});

test('cada versão e nome formam um projeto Compose próprio', () => {
  assert.equal(projectName('0.2.0-beta.2', 'avaliacao'), 'nexora-0-2-0-beta-2-avaliacao');
  assert.throws(() => projectName('0.2.0-beta.2', '../x'), /Nome/);
});

test('instalação nova usa dados e segredos próprios, e recusa reaproveitar recursos', () => {
  const base = mkdtempSync(join(tmpdir(), 'nexora-compose-'));
  try {
    const options = { base, name: 'a', version: '0.2.0-beta.2', port: 8586, hasResources: () => false };
    const first = prepareComposeProfile(options);
    const envFile = readFileSync(first.envFile, 'utf8');
    assert.match(envFile, /^NEXORA_BIND_ADDRESS=127\.0\.0\.1$/m);
    assert.match(envFile, /^NEXORA_PORT=8586$/m);
    assert.ok(envFile.includes(`NEXORA_DATA_PATH='${first.dir.replaceAll('\\', '/')}/data'`));
    assert.equal(prepareComposeProfile(options).reused, true);
    assert.equal(readFileSync(first.envFile, 'utf8'), envFile);
    assert.throws(() => prepareComposeProfile({ ...options, name: 'b', hasResources: () => true }), /já existem/);
    assert.throws(() => prepareComposeProfile({ ...options, port: 8585, name: 'c' }), /8585/);
    assert.deepEqual(composeArgs(first, ['stop']).slice(0, 3), ['compose', '-p', first.project]);
    assert.ok(composeArgs(first, ['stop']).includes(first.envFile));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('variáveis do shell não vazam para o Compose isolado', () => {
  const env = composeEnv({ PATH: 'p', POSTGRES_PASSWORD: 'x', NEXORA_DATA_PATH: 'y', COMPOSE_FILE: 'z', TZ: 't' });
  assert.deepEqual(env, { PATH: 'p' });
});
