import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { childEnv, linkForStart, mayOpen, OPENING, startStamp, writeDurable } from '../infrastructure/docker/unico.mjs';

const pidFile = (stamp, dir = '/var/lib/postgresql/data') => `57\n${dir}\n${stamp}\n5432\n`;

test('banco desligado corretamente abre, venha de onde vier', () => {
  for (const state of ['shut down', 'shut down in recovery']) {
    assert.equal(mayOpen({ state, pidFile: '', owner: '' }), true, state);
  }
});

test('banco em uso ou quebrado por outro contêiner é recusado', () => {
  for (const state of ['in production', 'in crash recovery', '']) {
    assert.equal(mayOpen({ state, pidFile: pidFile(200), owner: '' }), false, state);
    assert.equal(mayOpen({ state, pidFile: pidFile(200), owner: '100\n' }), false, state);
    assert.equal(mayOpen({ state, pidFile: '', owner: '' }), false, state);
  }
});

test('queda do próprio contêiner único se recupera sozinha', () => {
  assert.equal(startStamp(pidFile(100)), '100');
  assert.equal(mayOpen({ state: 'in production', pidFile: pidFile(100), owner: '100\n' }), true);
});

test('queda durante a própria partida não faz o banco ser recusado', () => {
  const owner = `100\n${OPENING}\n`;
  const state = 'in production';
  assert.equal(mayOpen({ state, pidFile: '', owner }), true, 'antes de o PostgreSQL criar o arquivo');
  assert.equal(mayOpen({ state, pidFile: pidFile(100), owner }), true, 'remoção do arquivo antigo não chegou ao disco');
  assert.equal(mayOpen({ state, pidFile: '', owner: `\n${OPENING}\n` }), true, 'primeira partida');
});

test('queda entre o PostgreSQL criar o arquivo e o registro da partida se recupera', () => {
  const link = '/run/nexora/banco-a';
  const state = 'in production';
  for (const known of ['100', '']) {
    const owner = `${known}\n${OPENING}\n${link}\n`;
    assert.equal(mayOpen({ state, pidFile: pidFile(200, link), owner }), true, 'arquivo da nossa partida');
    assert.equal(mayOpen({ state, pidFile: pidFile(200), owner }), false, 'outro servidor subiu depois');
    assert.equal(mayOpen({ state, pidFile: pidFile(200, '/run/nexora/banco-b'), owner }), false, 'atalho de outra partida');
  }
  assert.equal(mayOpen({ state, pidFile: pidFile(200, link), owner: '100\n' }), false, 'sem a marca, vale só o horário');
});

test('a marca de partida não libera um banco aberto por outro contêiner', () => {
  for (const owner of [`100\n${OPENING}\n`, `\n${OPENING}\n`]) {
    assert.equal(mayOpen({ state: 'in production', pidFile: pidFile(200), owner }), false);
    assert.equal(mayOpen({ state: 'in production', pidFile: '57\n', owner }), false, 'arquivo pela metade');
  }
});

// O Windows não permite fsync em pasta; a função só roda no contêiner Linux.
const linuxOnly = { skip: process.platform === 'win32' && 'fsync de pasta não existe no Windows' };

test('o registro da partida é trocado por inteiro', linuxOnly, () => {
  const dir = mkdtempSync(join(tmpdir(), 'nexora-dono-'));
  try {
    const file = join(dir, 'nexora.owner');
    writeDurable(file, '100\nabrindo\n');
    writeDurable(file, '200\n');
    assert.equal(readFileSync(file, 'utf8'), '200\n');
    assert.deepEqual(readdirSync(dir), ['nexora.owner']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cada partida usa um atalho inédito e apaga só o anterior', linuxOnly, () => {
  const dir = mkdtempSync(join(tmpdir(), 'nexora-atalho-'));
  const target = mkdtempSync(join(tmpdir(), 'nexora-banco-'));
  try {
    writeDurable(join(target, 'PG_VERSION'), '17');
    writeDurable(join(dir, 'estado'), 'ativo');
    const first = linkForStart(target, dir);
    const second = linkForStart(target, dir);
    assert.notEqual(first, second);
    assert.equal(readlinkSync(second), target);
    assert.equal(readdirSync(dir).length, 2);
    assert.deepEqual(readdirSync(target), ['PG_VERSION']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(target, { recursive: true, force: true });
  }
});

test('quem tem certeza pode assumir o banco', () => {
  assert.equal(mayOpen({ state: 'in production', pidFile: '', owner: '', assume: true }), true);
});

test('porta e pastas internas não mudam por causa do .env', () => {
  const env = childEnv({ NEXORA_PORT: '8591', NEXORA_UPLOADS_DIR: './data/uploads', NEXORA_CONFIG_DIR: './data/config', PUID: '1001' });
  assert.equal(env.NEXORA_PORT, '8585');
  assert.equal(env.NEXORA_UPLOADS_DIR, '/uploads');
  assert.equal(env.NEXORA_CONFIG_DIR, '/config');
  assert.equal(env.PUID, '1001');
});

test('o contêiner único usa banco e fila internos e ignora as senhas antigas', () => {
  const env = childEnv({ TZ: 'UTC', DATABASE_URL: 'postgresql://fora', POSTGRES_PASSWORD: 'x', REDIS_PASSWORD: 'y' });
  assert.equal(env.DATABASE_URL, 'postgresql://nexora@localhost/nexora?host=/var/run/postgresql&schema=public');
  assert.equal(env.REDIS_URL, 'redis://127.0.0.1:6379');
  assert.equal(env.TZ, 'UTC');
  assert.equal('POSTGRES_PASSWORD' in env || 'REDIS_PASSWORD' in env, false);
});
