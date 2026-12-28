// Testa packages/config a partir do código-fonte (sem depender de um build dos workspaces).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');
const work = mkdtempSync(join(tmpdir(), 'nexora-config-'));
after(() => rmSync(work, { recursive: true, force: true }));
mkdirSync(join(work, 'dist'));
writeFileSync(join(work, 'package.json'), '{"version":"0.0.0","type":"commonjs"}');
for (const name of ['index', 'version']) {
  const source = readFileSync(join(root, `packages/config/src/${name}.ts`), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  writeFileSync(join(work, 'dist', `${name}.js`), outputText);
}
const { loadEnv } = createRequire(import.meta.url)(join(work, 'dist', 'index.js'));
const base = { DATABASE_URL: 'postgresql://localhost/x' };

test('fora de contêiner o padrão é escutar só em 127.0.0.1', () => {
  assert.equal(loadEnv(base, false).host, '127.0.0.1');
  assert.equal(loadEnv({ ...base, NEXORA_HOST: '' }, false).host, '127.0.0.1');
});

test('em contêiner o padrão continua 0.0.0.0', () => {
  assert.equal(loadEnv(base, true).host, '0.0.0.0');
});

test('NEXORA_HOST explícito vence e valor inválido é recusado', () => {
  assert.equal(loadEnv({ ...base, NEXORA_HOST: '0.0.0.0' }, false).host, '0.0.0.0');
  assert.equal(loadEnv({ ...base, NEXORA_HOST: '::1' }, false).host, '::1');
  assert.throws(() => loadEnv({ ...base, NEXORA_HOST: 'exemplo invalido' }, false), /NEXORA_HOST/);
});

test('a API usa o host configurado', () => {
  const main = readFileSync(join(root, 'apps/api/src/main.ts'), 'utf8');
  assert.match(main, /app\.listen\(env\.port, env\.host\)/);
});
