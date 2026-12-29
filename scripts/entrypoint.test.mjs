// Executa o entrypoint em um sh, com os comandos de sistema trocados por registros e os caminhos da
// imagem por pastas temporárias. Nada é alterado fora delas.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';

const SH = process.platform === 'win32' ? 'C:\\Program Files\\Git\\usr\\bin\\sh.exe' : '/bin/sh';
const skip = !existsSync(SH) && 'sem sh nesta máquina';
const source = readFileSync(new URL('../infrastructure/docker/entrypoint.sh', import.meta.url), 'utf8');

/** `failing`: trecho de argumento que faz o chown falhar. */
function run(prepare = () => {}, failing = 'nada-falha') {
  const root = mkdtempSync(join(tmpdir(), 'nexora-entrypoint-'));
  const unix = root.replaceAll('\\', '/');
  try {
    for (const dir of ['config', 'cache', 'transcode', 'uploads', 'backups', 'media']) mkdirSync(join(root, dir));
    prepare(root);
    const stubs = [
      `id() { echo 0; }`,
      `groupmod() { :; }`,
      `usermod() { :; }`,
      `stat() { echo 1000; }`,
      `chown() { echo "chown $*" >> "${unix}/calls"; case "$*" in *${failing}*) return 1 ;; esac; }`,
    ].join('\n');
    const script = source
      .replace(/\r\n/g, '\n')
      .replace(/\/(config|cache|transcode|uploads|backups|media)\b/g, `${unix}/$1`)
      .replace('set -eu\n', `set -eu\n${stubs}\n`);
    writeFileSync(join(root, 'entrypoint.sh'), script);
    // Chamado com "exec": precisa ser um programa, não uma função.
    mkdirSync(join(root, 'bin'));
    writeFileSync(join(root, 'bin', 'gosu'), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });
    // No Windows o sh do Git precisa da própria pasta no PATH para achar mkdir e companhia.
    const env = { ...process.env, PATH: [join(root, 'bin'), dirname(SH), process.env.PATH].join(delimiter) };
    const result = spawnSync(SH, [`${unix}/entrypoint.sh`, 'echo', 'iniciou'], { encoding: 'utf8', env });
    const calls = readFileSync(join(root, 'calls'), 'utf8').replaceAll(unix, '').split('\n').filter(Boolean);
    return { ...result, config: calls.filter((call) => call.includes('/config')) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const key = (root) => writeFileSync(join(root, 'config', 'tmdb.key'), 'x');

test('/config: ajusta só a pasta e a chave, sem recursão', { skip }, () => {
  const result = run((root) => {
    key(root);
    writeFileSync(join(root, 'config', 'de-outro.conf'), 'x');
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.config, ['chown -h 1000:1000 /config', 'chown -h 1000:1000 /config/tmdb.key']);
});

test('sem chave, só a pasta', { skip }, () => {
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.config, ['chown -h 1000:1000 /config']);
});

test('chave que é um link não é tocada', { skip }, (t) => {
  let linked = true;
  const result = run((root) => {
    // Aponta para um arquivo: "-f" segue o link e aceitaria, só o "-L" o barra.
    writeFileSync(join(root, 'alheio'), 'x');
    try {
      symlinkSync(join(root, 'alheio'), join(root, 'config', 'tmdb.key'), 'file');
    } catch {
      linked = false;
    }
  });
  if (!linked) return t.skip('sem permissão para criar links');
  assert.deepEqual(result.config, ['chown -h 1000:1000 /config']);
});

test('não conseguir ajustar /config não impede o início', { skip }, () => {
  const result = run(key, '/config');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Não foi possível ajustar o dono de .*config\/tmdb\.key/);
  assert.match(result.stdout, /iniciou/);
  assert.equal(result.config.length, 2);
});
