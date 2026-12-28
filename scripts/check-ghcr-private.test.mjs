// Respostas sintéticas: nada aqui acessa a rede.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verify } from './check-ghcr-private.mjs';

const reply = (status, body) => ({ status, json: async () => body });

function fakeGitHub({ repo = reply(200, { visibility: 'private' }), pkg, auth = reply(403), tags } = {}) {
  return async (url, { headers }) => {
    if (url.includes('/repos/')) return repo;
    if (url.includes('/packages/container/')) {
      assert.equal(url, 'https://api.github.com/users/dono/packages/container/app-0.1');
      return pkg;
    }
    if (url.startsWith('https://ghcr.io/token')) {
      assert.equal(headers.Authorization, undefined);
      return auth;
    }
    return tags;
  };
}

const run = (phase, options) =>
  verify({ phase, repository: 'Dono/app-0.1', token: 'sintetico', fetchFn: fakeGitHub(options) });
const privatePkg = reply(200, { visibility: 'private' });

test('antes do push aceita pacote privado ou inexistente', async () => {
  assert.equal((await run('pre', { pkg: privatePkg })).package, 'private');
  assert.equal((await run('pre', { pkg: reply(404) })).package, 'inexistente');
});

test('depois do push exige pacote existente e privado', async () => {
  assert.equal((await run('post', { pkg: privatePkg })).package, 'private');
  await assert.rejects(run('post', { pkg: reply(404) }), /HTTP 404/);
});

test('pacote novo exige inexistência e usa o nome informado', async () => {
  const fetchFn = fakeGitHub({ pkg: reply(404) });
  const urls = [];
  const spy = (url, options) => {
    urls.push(url);
    return url.includes('/packages/container/') ? Promise.resolve(reply(404)) : fetchFn(url, options);
  };
  const options = { phase: 'new', repository: 'Dono/app-0.1', token: 'sintetico', packageName: 'app' };
  assert.equal((await verify({ ...options, fetchFn: spy })).image, 'ghcr.io/dono/app');
  assert.ok(urls.includes('https://api.github.com/users/dono/packages/container/app'));
  await assert.rejects(run('new', { pkg: privatePkg }), /já existe/);
  await assert.rejects(run('new', { pkg: reply(403) }), /confirmar/);
});

test('falha fechado para repositório não privado', async () => {
  for (const repo of [reply(200, { visibility: 'public' }), reply(200, { visibility: 'internal' }), reply(500)]) {
    await assert.rejects(run('pre', { repo, pkg: privatePkg }), /Repositório/);
  }
});

test('falha fechado para pacote público, interno ou sem resposta conclusiva', async () => {
  for (const pkg of [reply(200, { visibility: 'public' }), reply(200, { visibility: 'internal' }), reply(200, {})]) {
    await assert.rejects(run('pre', { pkg }), /não é privado/);
  }
  for (const status of [401, 403, 500]) {
    await assert.rejects(run('pre', { pkg: reply(status) }), /confirmar/);
  }
});

test('falha quando a leitura anônima funciona ou é inconclusiva', async () => {
  const auth = reply(200, { token: 'anonimo' });
  await assert.rejects(run('pre', { pkg: reply(404), auth, tags: reply(200, {}) }), /PÚBLICO/);
  await assert.rejects(run('pre', { pkg: privatePkg, auth: reply(500) }), /anônimo/);
  await assert.rejects(run('pre', { pkg: privatePkg, auth, tags: reply(429) }), /inesperada/);
  await run('pre', { pkg: privatePkg, auth, tags: reply(401) });
});
