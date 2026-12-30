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

test('o cache de miniaturas tem padrao em data/cache e aceita caminho próprio', () => {
  assert.match(loadEnv(base, false).cacheDir, /[\\/]data[\\/]cache$/);
  const custom = join(work, 'meu-cache');
  assert.equal(loadEnv({ ...base, NEXORA_CACHE_DIR: custom }, false).cacheDir, custom);
});

test('"Pular configuração" só vale por padrão fora de produção', () => {
  const skip = (extra) => loadEnv({ ...base, ...extra }, false).setupSkip;
  assert.equal(skip({}), true);
  assert.equal(skip({ NODE_ENV: 'development' }), true);
  assert.equal(skip({ NODE_ENV: 'test' }), true);
  assert.equal(skip({ NODE_ENV: 'production' }), false);
  assert.equal(skip({ NODE_ENV: 'production', NEXORA_SETUP_SKIP: '' }), false);
});

test('NEXORA_SETUP_SKIP explícito vence o padrão, e só aceita true ou false', () => {
  const skip = (NODE_ENV, NEXORA_SETUP_SKIP) => loadEnv({ ...base, NODE_ENV, NEXORA_SETUP_SKIP }, false).setupSkip;
  assert.equal(skip('production', 'true'), true);
  assert.equal(skip('production', ' TRUE '), true);
  assert.equal(skip('development', 'false'), false);
  assert.equal(skip('development', 'False'), false);
  for (const invalid of ['1', '0', 'sim', 'yes', 'truex']) {
    assert.throws(() => skip('development', invalid), /NEXORA_SETUP_SKIP deve ser true ou false/, invalid);
  }
});

test('diretório de configuração: data/config ou o informado', () => {
  assert.match(loadEnv(base, false).configDir, /[\\/]data[\\/]config$/);
  const custom = join(work, 'minha-config');
  assert.equal(loadEnv({ ...base, NEXORA_CONFIG_DIR: custom }, false).configDir, custom);
});

test('credencial do TMDB é opcional, validada e nunca repetida no erro', () => {
  // Valores sintéticos no formato esperado.
  const key = 'a'.repeat(32);
  const token = ['b'.repeat(20), 'c'.repeat(40), 'd'.repeat(20)].join('.');
  assert.equal(loadEnv(base, false).tmdbCredential, null);
  assert.equal(loadEnv({ ...base, NEXORA_TMDB_CREDENTIAL: `  ${key} ` }, false).tmdbCredential, key);
  assert.equal(loadEnv({ ...base, NEXORA_TMDB_CREDENTIAL: token }, false).tmdbCredential, token);
  assert.throws(
    () => loadEnv({ ...base, NEXORA_TMDB_CREDENTIAL: 'valor-invalido' }, false),
    (error) => /NEXORA_TMDB_CREDENTIAL/.test(error.message) && !error.message.includes('valor-invalido'),
  );
});

test('o simulador do TMDB só é aceito fora de produção e em loopback', () => {
  const url = (NEXORA_TMDB_TEST_URL, NODE_ENV = 'test') =>
    loadEnv({ ...base, NODE_ENV, NEXORA_TMDB_TEST_URL }, false).tmdbTestUrl;
  assert.equal(url('http://127.0.0.1:9999'), 'http://127.0.0.1:9999');
  assert.equal(url(''), null);
  for (const bad of ['https://outro.exemplo', 'http://192.168.0.2:80', 'http://127.0.0.1.exemplo:80', 'http://127.0.0.1:80/x']) {
    assert.throws(() => url(bad), /NEXORA_TMDB_TEST_URL/, bad);
  }
  assert.throws(() => url('http://127.0.0.1:9999', 'production'), /NEXORA_TMDB_TEST_URL/);
});

test('a API usa o host configurado', () => {
  const main = readFileSync(join(root, 'apps/api/src/main.ts'), 'utf8');
  assert.match(main, /app\.listen\(env\.port, env\.host\)/);
});

test('código de configuração: automático fora do loopback, dispensado em loopback, fixo se informado', () => {
  const code = (extra, container = false) => loadEnv({ ...base, ...extra }, container).setupCode;
  assert.equal(code({}), null);
  assert.equal(code({ NEXORA_HOST: '127.0.0.13' }), null);
  assert.equal(code({ NEXORA_HOST: '0.0.0.0' }), 'auto');
  assert.equal(code({}, true), 'auto');
  assert.equal(code({ NEXORA_SETUP_CODE: 'off' }, true), null);
  assert.equal(code({ NEXORA_SETUP_CODE: 'MEU-CODIGO-1' }), 'MEU-CODIGO-1');
  assert.throws(() => code({ NEXORA_SETUP_CODE: '1234' }), /ao menos 8/);
});

test('Swagger só fora de produção, salvo pedido explícito', () => {
  const docs = (extra) => loadEnv({ ...base, ...extra }, false).apiDocs;
  assert.equal(docs({}), true);
  assert.equal(docs({ NODE_ENV: 'production' }), false);
  assert.equal(docs({ NODE_ENV: 'production', NEXORA_API_DOCS: 'true' }), true);
});
