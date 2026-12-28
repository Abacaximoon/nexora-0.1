import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan } from './version.mjs';

test('workspaces, lockfile e Compose usam a versão do package.json raiz', () => {
  const stale = plan()
    .filter(([, current, expected]) => current !== expected)
    .map(([file]) => file);
  assert.deepEqual(stale, []);
});
