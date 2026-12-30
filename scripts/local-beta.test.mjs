import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { appEnv, checkHost, checkName, checkPorts, localHost, openProfile, parseArgs, redisConf, systemEnv } from './local-beta-lib.mjs';
import * as tools from './local-beta-tools.mjs';

let base;
beforeEach(() => (base = mkdtempSync(join(tmpdir(), 'nexora-local-'))));
afterEach(() => rmSync(base, { recursive: true, force: true }));

const ports = { api: 8592, pg: 55432, redis: 56379 };
const open = (extra = {}) =>
  openProfile({ profiles: join(base, 'profiles'), name: 'teste', version: '0.2.0-beta.2', ports, ...extra });

test('nomes de perfil não permitem caminhos nem nomes reservados do Windows', () => {
  assert.equal(checkName('avaliacao-1'), 'avaliacao-1');
  for (const bad of ['', '..', 'a/b', 'a\\b', 'A', 'con', 'com1', '-x', 'a'.repeat(41), undefined]) {
    assert.throws(() => checkName(bad), /Nome/, String(bad));
  }
});

test('portas reservadas, repetidas ou inválidas são recusadas', () => {
  checkPorts(ports);
  for (const api of [8585, 5432, 6379, 0, 70000, 55432]) assert.throws(() => checkPorts({ ...ports, api }), /[Pp]orta/);
});

test('perfil novo tem diretórios próprios e segredos aleatórios fora do marcador', () => {
  const profile = open();
  for (const dir of ['media', 'uploads', 'cache', 'logs', 'config', 'redis']) assert.ok(existsSync(join(profile.dir, dir)), dir);
  assert.ok(!existsSync(join(profile.dir, 'pgdata')), 'o initdb cria o cluster');
  const marker = readFileSync(join(profile.dir, 'profile.json'), 'utf8');
  assert.equal(profile.secrets.postgres.length, 64);
  assert.notEqual(profile.secrets.postgres, profile.secrets.redis);
  assert.ok(!marker.includes(profile.secrets.postgres) && !marker.includes(profile.secrets.redis));
  const other = open({ name: 'outro' });
  assert.notEqual(other.secrets.postgres, profile.secrets.postgres);
});

test('reabrir preserva dados, segredos e portas', () => {
  const first = open();
  writeFileSync(join(first.dir, 'uploads', 'fica.txt'), 'x');
  const again = open({ ports: {} });
  assert.equal(again.id, first.id);
  assert.deepEqual(again.ports, ports);
  assert.deepEqual(again.secrets, first.secrets);
  assert.ok(existsSync(join(first.dir, 'uploads', 'fica.txt')));
  assert.throws(() => open({ ports: { api: 8593 } }), /porta/i);
});

test('recusa pasta sem marcador e perfil de outra versão', () => {
  mkdirSync(join(base, 'profiles', 'antigo'), { recursive: true });
  assert.throws(() => open({ name: 'antigo' }), /marcador/);
  open();
  assert.throws(() => open({ version: '0.2.0-beta.3' }), /versão/);
});

test('mídia externa precisa terminar em nexora-e2e-beta2*/media, vazia e sem outro dono', () => {
  assert.throws(() => open({ mediaDir: join(base, 'filmes') }), /nexora-e2e-beta2/);
  assert.throws(() => open({ mediaDir: join(base, 'nexora-e2e', 'media') }), /nexora-e2e-beta2/);
  const busy = join(base, 'nexora-e2e-beta2-x', 'media');
  mkdirSync(busy, { recursive: true });
  writeFileSync(join(busy, 'a.txt'), 'x');
  assert.throws(() => open({ mediaDir: busy }), /vazia/);
  const mediaDir = join(base, 'nexora-e2e-beta2-run', 'media');
  const profile = open({ mediaDir });
  assert.equal(profile.mediaDir, mediaDir);
  assert.throws(() => open({ name: 'outro', mediaDir }), /outro perfil/);
  assert.equal(open().mediaDir, mediaDir);
  assert.throws(() => open({ mediaDir: join(base, 'nexora-e2e-beta2-y', 'media') }), /mídia/);
});

test('mídia da Beta 3 aceita só nexora-e2e-beta3-*/media, com as mesmas proteções', () => {
  for (const folder of ['nexora-e2e-beta3', 'nexora-e2e-beta3-', 'nexora-e2e-beta30', 'nexora-e2e-beta4-x', 'x-nexora-e2e-beta3-x']) {
    assert.throws(() => open({ mediaDir: join(base, folder, 'media') }), /nexora-e2e-beta/, folder);
  }
  assert.throws(() => open({ mediaDir: join(base, 'nexora-e2e-beta3-x', 'outra') }), /nexora-e2e-beta/);
  const busy = join(base, 'nexora-e2e-beta3-cheia', 'media');
  touch(join(busy, 'a.txt'));
  assert.throws(() => open({ mediaDir: busy }), /vazia/);
  const mediaDir = join(base, 'nexora-e2e-beta3-run', 'media');
  const profile = open({
    version: '0.2.0-beta.3',
    host: '127.0.0.3',
    ports: { ...ports, api: 8587 },
    mediaDir,
  });
  assert.equal(profile.mediaDir, mediaDir);
  assert.equal(profile.host, '127.0.0.3');
  assert.equal(profile.ports.api, 8587);
  assert.throws(() => open({ name: 'outro', mediaDir }), /outro perfil/);
});

test('ambiente da aplicação é isolado do .env e do shell', () => {
  const profile = open();
  const env = appEnv(profile, {
    systemRoot: 'C:\\Windows',
    ffmpeg: 'ffmpeg.exe',
    ffprobe: 'ffprobe.exe',
    system: { SystemRoot: 'C:\\Windows', DATABASE_URL: 'postgresql://antigo', NEXORA_PORT: '8585', TRUST_PROXY: '5' },
  });
  assert.equal(env.NEXORA_HOST, '127.0.0.1');
  assert.equal(env.NEXORA_PORT, '8592');
  assert.equal(env.TRUST_PROXY, '0');
  assert.match(env.DATABASE_URL, /^postgresql:\/\/nexora:[0-9a-f]{64}@127\.0\.0\.1:55432\/nexora/);
  assert.match(env.REDIS_URL, /^redis:\/\/:[0-9a-f]{64}@127\.0\.0\.1:56379$/);
  assert.equal(env.NEXORA_MEDIA_ROOTS, profile.mediaDir);
  assert.equal(env.NEXORA_CACHE_DIR, join(profile.dir, 'cache'));
  assert.equal(env.CHECKPOINT_DISABLE, '1');
  // Launcher local roda em produção, mas oferece "Pular configuração" para testes.
  assert.deepEqual([env.NODE_ENV, env.NEXORA_SETUP_SKIP], ['production', 'true']);
  // Toda chave do .env.example fica definida, para o Prisma não completar nada a partir do .env.
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  const appKeys = [...example.split('# --- Docker')[0].matchAll(/^([A-Z0-9_]+)=/gm)].map((match) => match[1]);
  assert.deepEqual(appKeys.filter((key) => !/_PASSWORD$/.test(key) && env[key] === undefined), []);
});

test('Redis do perfil: loopback, senha própria e persistência', () => {
  const conf = redisConf(open());
  for (const line of ['bind 127.0.0.1', 'port 56379', 'appendonly yes', 'maxmemory-policy noeviction']) {
    assert.ok(conf.includes(`${line}\n`), line);
  }
  assert.match(conf, /^requirepass [0-9a-f]{64}$/m);
});

test('host alternativo só em loopback separa os cookies e fica gravado no perfil', () => {
  assert.equal(open().host, '127.0.0.1');
  for (const host of ['0.0.0.0', '192.168.0.2', 'localhost', '127.0.0.300']) {
    assert.throws(() => open({ name: 'x', host }), /loopback/, host);
  }
  const profile = open({ name: 'avaliacao', host: '127.0.0.2' });
  assert.equal(open({ name: 'avaliacao', ports: {} }).host, '127.0.0.2');
  assert.throws(() => open({ name: 'avaliacao', host: '127.0.0.1' }), /host/);
  const env = appEnv(profile, { ffmpeg: 'f', ffprobe: 'p', system: {} });
  assert.equal(env.NEXORA_HOST, '127.0.0.2');
  assert.match(env.DATABASE_URL, /@127\.0\.0\.1:/);
  assert.equal(parseArgs(['start', '--name', 'a', '--host', '127.0.0.2']).host, '127.0.0.2');
});

test('--lan é uma flag sem valor, em qualquer ação e posição', () => {
  const args = parseArgs(['start', '--lan', '--name', 'a', '--port', '8592']);
  assert.deepEqual([args.lan, args.name, args.ports], [true, 'a', { api: 8592 }]);
  for (const command of ['start', 'stop', 'restart', 'status']) assert.equal(parseArgs([command, '--name', 'a', '--lan']).lan, true);
  assert.equal(parseArgs(['start', '--name', 'a']).lan, undefined);
  assert.throws(() => parseArgs(['start', '--name', 'a', '--lan', 'true']), /Uso/);
  assert.throws(() => parseArgs(['start', '--name', '--lan']), /Uso|Nome/);
});

test('0.0.0.0 só é aceito com --lan, e nenhum outro endereço de fora do loopback', () => {
  assert.throws(() => checkHost('0.0.0.0'), /--lan/);
  assert.equal(checkHost('0.0.0.0', { lan: true }), '0.0.0.0');
  assert.equal(checkHost('127.0.0.2', { lan: true }), '127.0.0.2');
  for (const host of ['192.168.0.2', '::', 'localhost']) assert.throws(() => checkHost(host, { lan: true }), /loopback/, host);
  assert.throws(() => open({ host: '0.0.0.0' }), /--lan/);
  assert.throws(() => open({ lan: true, host: '127.0.0.2' }), /--lan/);
  assert.ok(!existsSync(join(base, 'profiles', 'teste')), 'recusa não cria perfil');
});

test('perfil de rede local fica gravado, reabre com as mesmas regras e não expõe banco nem Redis', () => {
  const profile = open({ lan: true });
  assert.deepEqual([profile.host, profile.lan, localHost(profile)], ['0.0.0.0', true, '127.0.0.1']);
  const marker = JSON.parse(readFileSync(join(profile.dir, 'profile.json'), 'utf8'));
  assert.deepEqual([marker.host, marker.lan], ['0.0.0.0', true]);
  for (const extra of [{}, { lan: true }, { lan: true, host: '0.0.0.0' }]) assert.equal(open({ ports: {}, ...extra }).id, profile.id);
  assert.throws(() => open({ host: '0.0.0.0' }), /--lan/);
  assert.throws(() => open({ host: '127.0.0.1' }), /host/);
  const env = appEnv(profile, { ffmpeg: 'f', ffprobe: 'p', system: {} });
  assert.equal(env.NEXORA_HOST, '0.0.0.0');
  assert.match(env.DATABASE_URL, /@127\.0\.0\.1:/);
  assert.match(env.REDIS_URL, /@127\.0\.0\.1:/);
  assert.match(redisConf(profile), /^bind 127\.0\.0\.1$/m);
});

test('perfil só local não vira de rede com --lan', () => {
  const profile = open({ host: '127.0.0.2' });
  assert.throws(() => open({ lan: true }), /só local/);
  assert.throws(() => open({ lan: true, host: '0.0.0.0' }), /só local/);
  assert.equal(open().host, '127.0.0.2');
  assert.equal(open().lan, undefined);
  assert.equal(localHost(profile), '127.0.0.2');
});

test('endereço da rede local: primeiro IPv4 externo, ou nenhum', () => {
  const item = (address, internal = false, family = 'IPv4') => ({ address, internal, family });
  const interfaces = { lo: [item('127.0.0.1', true)], a: [item('fe80::1', false, 'IPv6'), item('169.254.1.1')], b: [item('192.168.0.9')] };
  assert.equal(tools.lanAddress(interfaces), '192.168.0.9');
  assert.equal(tools.lanAddress({ lo: interfaces.lo }), null);
});

test('porta ocupada é detectada ao escutar em 0.0.0.0', async () => {
  for (const host of ['127.0.0.1', '0.0.0.0']) {
    const server = net.createServer();
    await new Promise((done) => server.listen(0, host, done));
    const { port } = server.address();
    assert.equal(await tools.portInUse(port, '0.0.0.0'), true, host);
    await new Promise((done) => server.close(done));
    assert.equal(await tools.portInUse(port, '0.0.0.0'), false, host);
  }
});

const NODE = join('node-v24.23.0-win-x64', 'node.exe');
const touch = (file) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '');
};

/** Arquivos vazios: passam na verificação de existência, mas nada é executado de fato. */
function fakeTools(dir) {
  const redis = 'redis/Redis-8.12.2-Windows-x64-msys2';
  const ffmpeg = 'ffmpeg/ffmpeg-9.1-essentials_build/bin';
  const files = [
    NODE,
    `${redis}/redis-server.exe`,
    `${redis}/redis-cli.exe`,
    `${ffmpeg}/ffmpeg.exe`,
    `${ffmpeg}/ffprobe.exe`,
    ...['initdb', 'pg_ctl', 'psql', 'createdb'].map((name) => `postgres/pgsql/bin/${name}.exe`),
  ];
  for (const file of files) touch(join(dir, file));
  return dir;
}

test('NEXORA_TOOLS_DIR explícito vence e vira caminho absoluto', () => {
  touch(join(base, '.tmp', 'tools', NODE));
  assert.equal(tools.toolsDir(base, { NEXORA_TOOLS_DIR: join(base, 'outro') }), join(base, 'outro'));
  assert.equal(tools.toolsDir(base, { NEXORA_TOOLS_DIR: 'relativo' }), resolve('relativo'));
});

test('.tmp/tools da aplicação é usado só quando tem o node.exe', () => {
  const env = { LOCALAPPDATA: join(base, 'local') };
  const fallback = join(base, 'local', 'Temp', 'opencode');
  mkdirSync(join(base, '.tmp', 'tools'), { recursive: true });
  assert.equal(tools.toolsDir(base, env), fallback);
  touch(join(base, '.tmp', 'tools', NODE));
  assert.equal(tools.toolsDir(base, env), join(base, '.tmp', 'tools'));
});

test('linha de comando do supervisor leva a pasta de ferramentas, com aspas seguras', () => {
  assert.equal(tools.commandLine(['C:\\a b\\node.exe', 'D:\\']), '"C:\\a b\\node.exe" "D:\\\\"');
  const launcher = readFileSync(new URL('./local-beta.mjs', import.meta.url), 'utf8');
  assert.match(launcher, /profile\.id, tools\.dir\]/);
});

const onlyWindows = { skip: process.platform !== 'win32' };
test('supervisor usa a pasta recebida sem NEXORA_TOOLS_DIR no ambiente', onlyWindows, async () => {
  const freePort = () =>
    new Promise((done) => {
      const server = net.createServer().listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => done(port));
      });
    });
  const profile = open({ ports: { api: await freePort(), pg: await freePort(), redis: await freePort() } });
  const dir = fakeTools(join(base, 'ferramentas fora do temp'));
  // Como no WMI: o ambiente não traz a variável, e o local padrão não tem ferramentas.
  const result = spawnSync(
    process.execPath,
    [join(import.meta.dirname, 'local-beta-supervisor.mjs'), join(base, 'profiles'), profile.name, profile.id, dir],
    { env: { ...systemEnv(), LOCALAPPDATA: join(base, 'vazio') }, encoding: 'utf8', timeout: 60_000 },
  );
  assert.doesNotMatch(result.stderr, /Ferramentas ausentes/);
  const state = JSON.parse(readFileSync(join(profile.dir, 'last-state.json'), 'utf8'));
  assert.match(state.error, /initdb\.exe falhou/);
});

test('argumentos do launcher', () => {
  assert.deepEqual(parseArgs(['start', '--name', 'a', '--port', '8592', '--pg-port', '55432']), {
    command: 'start',
    name: 'a',
    ports: { api: 8592, pg: 55432 },
    mediaDir: undefined,
    host: undefined,
  });
  assert.throws(() => parseArgs(['destroy', '--name', 'a']), /Uso/);
  assert.throws(() => parseArgs(['start', '--name', 'a', '--banana', '1']), /Uso/);
});
