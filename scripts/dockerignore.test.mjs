// O estágio de build faz "COPY . ." e "npm run build": o que o .dockerignore remove não pode faltar
// ao tsc. Sem Docker aqui: as regras são aplicadas em JavaScript (última regra que casa vence).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, matchesGlob, relative, resolve } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';
import { rejectAppEntry } from '../infrastructure/docker/runtime-rules.mjs';

const root = resolve(import.meta.dirname, '..');
const rules = readFileSync(join(root, '.dockerignore'), 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => ({ include: line.startsWith('!'), pattern: line.replace(/^!/, '') }));

const prefixes = (path) => path.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'));

/** Como o Docker: a regra vale para o caminho ou para qualquer pasta acima dele. */
function matches(path, list) {
  const candidates = prefixes(path);
  let included = true;
  for (const rule of list) {
    if (candidates.some((candidate) => matchesGlob(candidate, rule.pattern))) included = rule.include;
  }
  return included;
}

/**
 * Poda de diretório (fsutil/filter.go do BuildKit): uma pasta excluída só é percorrida se alguma
 * exceção "!" começar por ela. Aqui vale sempre, mais estrito que o BuildKit, que não poda quando
 * há curinga no meio de uma exceção.
 */
function walked(dir, list) {
  return (
    matches(dir, list) ||
    list.some((rule) => rule.include && `${rule.pattern.replace(/\/\*\*?$/, '')}/`.startsWith(`${dir}/`))
  );
}

const inContext = (path, list = rules) =>
  prefixes(path).slice(0, -1).every((dir) => walked(dir, list)) && matches(path, list);

test('o contexto leva o setup de testes do web, exigido pelo tsc', () => {
  assert.ok(inContext('apps/web/src/test/setup.ts'));
});

test('a pasta excluída por **/test é percorrida por causa da exceção, sem abrir as demais', () => {
  assert.ok(!matches('apps/web/src/test', rules), 'a pasta em si continua excluída');
  assert.ok(walked('apps/web/src/test', rules));
  for (const dir of ['apps/api/test', 'apps/worker/test', 'packages/media/test', 'packages/shared/test']) {
    assert.ok(!walked(dir, rules), dir);
  }
  // Controle do modelo: uma exceção que não começa pela pasta perderia o arquivo na poda.
  const pruned = [
    { include: false, pattern: '**/test' },
    { include: true, pattern: '**/setup.ts' },
  ];
  assert.ok(matches('apps/web/src/test/setup.ts', pruned));
  assert.ok(!inContext('apps/web/src/test/setup.ts', pruned));
});

test('a imagem final não recebe o setup nem outros testes', () => {
  for (const path of ['apps/web/src/test/setup.ts', 'apps/web/src/app/guards.test.tsx']) {
    assert.ok(rejectAppEntry(path, 'file'), path);
  }
});

test('segredos, dados locais e demais testes continuam fora do contexto', () => {
  for (const path of [
    '.env',
    '.env.local',
    '.tmp/profiles/x/secrets.json',
    'data/media/a.mkv',
    'apps/web/.tmp/x',
    'apps/web/src/test/outro.ts',
    'apps/web/src/test/dados.json',
    'apps/web/src/test/sub/setup.ts',
    'apps/web/src/features/x/test/y.ts',
    'packages/shared/test/shared.test.ts',
    'apps/worker/test/dedup.test.ts',
    'apps/api/test/auth.test.ts',
    'packages/media/test/media.test.ts',
    'tests/e2e/nexora.spec.ts',
    'x/nexora-e2e-beta3-1/media/a.mkv',
  ]) {
    assert.ok(!inContext(path), path);
  }
});

test('o web passa no tsc apenas com os arquivos do contexto Docker', () => {
  const web = join(root, 'apps/web');
  const toContext = (file) => relative(root, file).replaceAll('\\', '/');
  const { config } = ts.readConfigFile(join(web, 'tsconfig.app.json'), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, web);
  const rootNames = parsed.fileNames.filter((file) => inContext(toContext(file)));
  const program = ts.createProgram({ rootNames, options: { ...parsed.options, incremental: false, noEmit: true } });
  const errors = ts.getPreEmitDiagnostics(program).map((d) => {
    const where = d.file ? `${toContext(d.file.fileName)}: ` : '';
    return `${where}TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
  });
  assert.equal(errors.length, 0, `${errors.length} erros, por exemplo:\n${errors.slice(0, 5).join('\n')}`);
  const missing = program
    .getSourceFiles()
    .map((source) => toContext(source.fileName))
    .filter((path) => !path.startsWith('..') && !path.split('/').includes('node_modules') && !inContext(path));
  assert.deepEqual(missing, []);
});
