// Ferramentas portáteis, portas e canal de controle compartilhados pelo launcher e supervisor.
import { existsSync } from 'node:fs';
import net from 'node:net';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';

const NODE = join('node-v24.23.0-win-x64', 'node.exe');

/** NEXORA_TOOLS_DIR; senão <app>/.tmp/tools, se tiver o Node; senão %LOCALAPPDATA%\Temp\opencode. */
export function toolsDir(root = resolve(import.meta.dirname, '..'), env = process.env) {
  if (env.NEXORA_TOOLS_DIR) return resolve(env.NEXORA_TOOLS_DIR);
  const local = join(root, '.tmp', 'tools');
  return existsSync(join(local, NODE)) ? local : join(env.LOCALAPPDATA ?? '', 'Temp', 'opencode');
}

/** Linha de comando do Windows: barras antes das aspas finais precisam ser dobradas. */
export const commandLine = (parts) => parts.map((part) => `"${part.replace(/\\+$/, '$&$&')}"`).join(' ');

export function toolPaths(base = toolsDir()) {
  const pg = (name) => join(base, 'postgres', 'pgsql', 'bin', `${name}.exe`);
  const redis = join(base, 'redis', 'Redis-8.12.2-Windows-x64-msys2');
  const ffmpeg = join(base, 'ffmpeg', 'ffmpeg-9.1-essentials_build', 'bin');
  const tools = {
    node: join(base, NODE),
    redisServer: join(redis, 'redis-server.exe'),
    redisCli: join(redis, 'redis-cli.exe'),
    ffmpeg: join(ffmpeg, 'ffmpeg.exe'),
    ffprobe: join(ffmpeg, 'ffprobe.exe'),
  };
  const required = [...Object.values(tools), ...['initdb', 'pg_ctl', 'psql', 'createdb'].map(pg)];
  const missing = required.filter((file) => !existsSync(file));
  if (missing.length) throw new Error(`Ferramentas ausentes (ajuste NEXORA_TOOLS_DIR):\n${missing.join('\n')}`);
  return { ...tools, pg, dir: base };
}

const externalIPv4 = (interfaces) =>
  Object.values(interfaces)
    .flat()
    .filter((item) => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
    .map((item) => item.address);

/** Primeiro IPv4 da rede local (ignora loopback e autoconfiguração 169.254); null se não houver. */
export const lanAddress = (interfaces = networkInterfaces()) => externalIPv4(interfaces)[0] ?? null;

const accepts = (port, host) =>
  new Promise((done) => {
    const socket = net.connect({ port, host });
    const end = (value) => {
      socket.destroy();
      done(value);
    };
    socket.once('connect', () => end(true));
    socket.once('error', () => end(false));
    socket.setTimeout(1000, () => end(false));
  });

/**
 * No Windows, escutar em um endereço funciona mesmo com outro processo em outro (127.0.0.1 x 0.0.0.0):
 * testa conectando. Para 0.0.0.0, que não aceita conexão, testa o loopback e cada IPv4 da máquina.
 */
export async function portInUse(port, host = '127.0.0.1') {
  const targets = host === '0.0.0.0' ? ['127.0.0.1', ...externalIPv4(networkInterfaces())] : [host];
  if ((await Promise.all(targets.map((target) => accepts(port, target)))).includes(true)) return true;
  return new Promise((done) => {
    const server = net.createServer();
    server.once('error', () => done(true));
    server.listen(port, host, () => server.close(() => done(false)));
  });
}

export const pipeName = (id) => `\\\\.\\pipe\\nexora-local-${id}`;

/** Fala com o supervisor do perfil; null quando ele não está em execução. */
export function control(id, command = 'status') {
  return new Promise((done) => {
    const socket = net.connect(pipeName(id));
    let data = '';
    socket.setTimeout(5000, () => socket.destroy());
    socket.on('connect', () => socket.write(`${command} ${id}\n`));
    socket.on('data', (chunk) => (data += chunk));
    socket.on('error', () => undefined);
    socket.on('close', () => {
      try {
        const state = JSON.parse(data);
        done(state.id === id ? state : null);
      } catch {
        done(null);
      }
    });
  });
}
