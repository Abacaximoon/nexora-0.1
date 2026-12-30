// Execução local isolada no Windows, sem Docker: um perfil = PostgreSQL, Redis, mídia, uploads e
// segredos próprios em .tmp/profiles/<nome>. Não cria usuários, não faz seed e não apaga dados.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { checkHost, loadProfile, localHost, openProfile, parseArgs, setupCode, systemEnv } from './local-beta-lib.mjs';
import { commandLine, control, lanAddress, portInUse, toolPaths } from './local-beta-tools.mjs';

const root = resolve(import.meta.dirname, '..');
const profiles = join(root, '.tmp', 'profiles');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const freePort = () =>
  new Promise((done, fail) => {
    const server = net.createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

/** Os artefatos precisam existir e já honrar NEXORA_HOST, senão a API ficaria exposta na rede. */
function checkBuild() {
  const expected = {
    'apps/api/dist/main.js': 'env.host',
    'packages/config/dist/index.js': 'NEXORA_HOST',
    'apps/worker/dist/main.js': '',
  };
  for (const [file, text] of Object.entries(expected)) {
    const path = join(root, file);
    if (!existsSync(path) || !readFileSync(path, 'utf8').includes(text)) {
      throw new Error(`Build ausente ou antigo (${file}). Rode "npm run build" antes.`);
    }
  }
  if (!existsSync(join(root, 'apps/web/dist/index.html'))) throw new Error('Web não compilado. Rode "npm run build".');
}

/** Cria o processo pelo WMI, fora do shell e do job object de quem chamou. Ele NÃO herda este ambiente. */
function launchDetached(node, args) {
  const script = [
    "$s = New-CimInstance -CimClass (Get-CimClass Win32_ProcessStartup) -Property @{ShowWindow=[uint16]0} -ClientOnly",
    "$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine=$env:NX_COMMAND; CurrentDirectory=$env:NX_CWD; ProcessStartupInformation=$s}",
    'exit [int]$r.ReturnValue',
  ].join('; ');
  const system = systemEnv();
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...system, PSModulePath: process.env.PSModulePath ?? '', NX_COMMAND: commandLine([node, ...args]), NX_CWD: root },
    stdio: 'ignore',
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error('Não foi possível criar o processo supervisor.');
}

async function start({ name, ports, mediaDir, host, lan }) {
  const tools = toolPaths();
  checkBuild();
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const existing = loadProfile(profiles, name);
  const running = existing && (await control(existing.id));
  if (!existing) {
    ports = { api: ports.api ?? 8586, pg: ports.pg ?? (await freePort()), redis: ports.redis ?? (await freePort()) };
    const bind = checkHost(host ?? (lan ? '0.0.0.0' : '127.0.0.1'), { lan });
    for (const [label, port] of Object.entries(ports)) {
      if (await portInUse(port, label === 'api' ? bind : undefined)) throw new Error(`A porta ${port} já está em uso; nenhum perfil foi criado.`);
    }
  }
  const profile = openProfile({ profiles, name, version, ports, mediaDir, host, lan });
  if (!running) launchDetached(tools.node, [join(import.meta.dirname, 'local-beta-supervisor.mjs'), profiles, name, profile.id, tools.dir]);

  let seen = false;
  const end = Date.now() + 300_000;
  while (Date.now() < end) {
    const state = await control(profile.id);
    if (state?.state === 'ready') return report(profile, state);
    if (state?.error) throw new Error(`${state.error} (logs em ${join(profile.dir, 'logs')})`);
    if (state) seen = true;
    else if (seen || Date.now() > end - 270_000) throw new Error(`O supervisor não está ativo; veja ${join(profile.dir, 'logs')}`);
    await sleep(500);
  }
  throw new Error('Tempo esgotado aguardando o perfil ficar pronto.');
}

async function stop({ name }) {
  const profile = loadProfile(profiles, name);
  if (!profile) throw new Error('Perfil inexistente.');
  if (!(await control(profile.id, 'stop'))) return console.log(`${name}: já estava parado.`);
  const end = Date.now() + 120_000;
  while (await control(profile.id)) {
    if (Date.now() > end) throw new Error('O supervisor não encerrou a tempo.');
    await sleep(500);
  }
  console.log(`${name}: parado. Dados preservados em ${profile.dir}`);
}

function lanLines(profile) {
  const port = profile.ports.api;
  const address = lanAddress();
  return [
    address ? `Rede local: http://${address}:${port}` : 'Rede local: nenhum IPv4 de rede encontrado; use a URL local.',
    'Aviso: acessível a quem estiver na mesma rede, sem TLS; use só em rede confiável (e confira o firewall).',
    `Código para configurar ou pular a configuração: ${setupCode(profile)}`,
  ];
}

async function report(profile, state) {
  let health = 'sem resposta';
  if (state) {
    health = await fetch(`http://${localHost(profile)}:${profile.ports.api}/api/health`, { signal: AbortSignal.timeout(3000) })
      .then(async (response) => (await response.json()).status)
      .catch(() => health);
  }
  console.log(
    [
      `Perfil: ${profile.name} (versão ${profile.version})`,
      `Estado: ${state ? state.state : 'parado'}${state?.step && state.state === 'starting' ? ` — ${state.step}` : ''}`,
      `URL: http://${localHost(profile)}:${profile.ports.api}  health: ${health}`,
      ...(profile.lan ? lanLines(profile) : []),
      `Portas: API ${profile.ports.api}, PostgreSQL ${profile.ports.pg}, Redis ${profile.ports.redis}`,
      `PIDs: ${state ? [`supervisor ${state.pid}`, ...Object.entries(state.pids).map((e) => e.join(' '))].join(', ') : '-'}`,
      `Mídia: ${profile.mediaDir}`,
      `Dados: ${profile.dir}`,
    ].join('\n'),
  );
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (process.platform !== 'win32') throw new Error('Este launcher é só para Windows.');
  if (args.command === 'start') await start(args);
  else if (args.command === 'stop') await stop(args);
  else if (args.command === 'restart') {
    await stop(args);
    await start(args);
  } else {
    const profile = loadProfile(profiles, args.name);
    if (!profile) throw new Error('Perfil inexistente.');
    await report(profile, await control(profile.id));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
