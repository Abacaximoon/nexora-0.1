import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { composeArgs, composeEnv, prepareComposeProfile, projectName } from './compose-fresh.mjs';

const root = resolve(import.meta.dirname, '..');
const compose = readFileSync(join(root, 'compose.yaml'), 'utf8').replaceAll('\r\n', '\n');

test('compose atende a rede local por padrão e não exige senha nenhuma', () => {
  assert.match(compose, /"\$\{NEXORA_BIND_ADDRESS:-0\.0\.0\.0\}:\$\{NEXORA_PORT:-8585\}:8585"/);
  assert.doesNotMatch(compose, /PASSWORD|SETUP_SKIP|API_DOCS/);
});

test('compose é um serviço só, com os volumes da instalação antiga', () => {
  const services = compose.split('\nservices:\n')[1].split('\nvolumes:\n')[0];
  assert.deepEqual(
    [...services.matchAll(/^ {2}([a-z-]+):$/gm)].map((match) => match[1]),
    ['nexora'],
  );
  assert.match(compose, /^name: nexora$/m);
  assert.match(compose, /\nvolumes:\n {2}config:\n {2}postgres-data:\n?$/);
  assert.match(compose, /- postgres-data:\/var\/lib\/postgresql\/data$/m);
  for (const dir of ['media', 'uploads', 'cache']) {
    assert.ok(compose.includes(`\${NEXORA_DATA_PATH:-./data}/${dir}:/${dir}`), dir);
  }
});

test('os dois composes limitam permissões, memória, processos e log', () => {
  const dockge = readFileSync(join(root, 'compose.dockge.yaml'), 'utf8').replaceAll('\r\n', '\n');
  for (const text of [compose, dockge]) {
    assert.match(text, /^ {4}security_opt:\n {6}- no-new-privileges:true$/m);
    assert.match(text, /^ {4}cap_drop: \[ALL\]$/m);
    assert.match(text, /^ {4}cap_add: \[CHOWN, DAC_OVERRIDE, FOWNER, KILL, SETGID, SETUID\]$/m);
    assert.match(text, /^ {4}mem_limit: \$\{NEXORA_MEMORY_LIMIT:-4g\}$/m);
    assert.match(text, /^ {4}pids_limit: \d+$/m);
    assert.match(text, /^ {8}max-size: "10m"$/m);
  }
  // Uma tag fixa: "latest" não acompanha as betas.
  assert.match(dockge, /^ {4}image: ghcr\.io\/abacaximoon\/nexora:v\d/m);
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
  const env = composeEnv({ PATH: 'p', NEXORA_ENV_FILE: 'x', NEXORA_DATA_PATH: 'y', COMPOSE_FILE: 'z' });
  assert.deepEqual(env, { PATH: 'p' });
});
