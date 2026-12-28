// Nomes sintéticos: testa somente as regras de conteúdo da imagem de download.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasSecret, rejectAppEntry } from '../infrastructure/docker/runtime-rules.mjs';

test('aceita o necessário para executar', () => {
  for (const rel of [
    'apps/api/package.json',
    'apps/api/dist/main.js',
    'apps/web/dist/index.html',
    'packages/database/prisma/schema.prisma',
    'packages/database/prisma/migrations/20260101000000_x/migration.sql',
    'node_modules/dep/index.js',
    'node_modules/dep/LICENSE.md',
    'node_modules/.prisma/client/index.js',
  ]) {
    assert.equal(rejectAppEntry(rel, 'file'), null, rel);
  }
  assert.equal(rejectAppEntry('node_modules/@nexora/shared', 'link'), null);
});

test('rejeita fontes, mapas, configurações, testes, docs e segredos', () => {
  for (const rel of [
    'apps/api/src/main.ts',
    'apps/api/dist/main.js.map',
    'apps/api/dist/main.d.ts',
    'apps/api/tsconfig.json',
    'apps/web/dist/index.js.map',
    'package.json',
    '.env',
    'README.md',
    'tests/e2e/a.js',
    'node_modules/dep/.env',
    'node_modules/dep/test/a.js',
    'node_modules/dep/index.js.map',
    'node_modules/typescript/lib/typescript.js',
  ]) {
    assert.notEqual(rejectAppEntry(rel, 'file'), null, rel);
  }
  assert.notEqual(rejectAppEntry('node_modules/@nexora/web', 'link'), null);
  assert.notEqual(rejectAppEntry('apps/api/dist/link.js', 'link'), null);
});

test('detecta credenciais com formato real', () => {
  assert.equal(hasSecret(`ghp_${'a'.repeat(36)}`), true);
  assert.equal(hasSecret('-----BEGIN PRIVATE KEY-----'), false);
});
