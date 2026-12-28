import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseProbe, probeMedia } from '../src/probe';

const calls = vi.hoisted(() => [] as string[][]);

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    execFile: ((binary: string, args: string[], ...rest: unknown[]) => {
      calls.push(args);
      return (actual.execFile as (...a: unknown[]) => unknown)(binary, args, ...rest);
    }) as typeof actual.execFile,
  };
});

const { FFMPEG_PATH, FFPROBE_PATH } = process.env;
let dir: string;
beforeEach(async () => {
  calls.length = 0;
  dir = await mkdtemp(path.join(tmpdir(), 'nexora-probe-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('segurança do ffprobe', () => {
  it('restringe protocolos antes da entrada', async () => {
    const file = path.join(dir, 'a.mp4');
    await writeFile(file, 'x');
    await probeMedia(file, { ffprobePath: path.join(dir, 'inexistente') }).catch(() => undefined);
    const args = calls[0]!;
    expect(args.slice(args.indexOf('-protocol_whitelist'), args.indexOf('-protocol_whitelist') + 2)).toEqual([
      '-protocol_whitelist',
      'file',
    ]);
    expect(args.at(-1)).toBe(file);
  });

  it('recusa playlist mesmo que o ffprobe a entenda', () => {
    const raw = { format: { format_name: 'hls' }, streams: [{ codec_type: 'video', width: 2, height: 2 }] };
    expect(() => parseProbe(raw, '/a.mp4', 1)).toThrow(expect.objectContaining({ code: 'PROBE_FAILED' }));
  });

  // Precisa de FFmpeg real: defina FFMPEG_PATH e FFPROBE_PATH.
  it.skipIf(!FFMPEG_PATH || !FFPROBE_PATH)(
    'analisa um MP4 válido e não acessa a rede por um .mp4 que é playlist',
    async () => {
      const valid = path.join(dir, 'valido.mp4');
      execFileSync(FFMPEG_PATH!, [
        '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=1:size=64x64:rate=5',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', valid,
      ]);
      await expect(probeMedia(valid)).resolves.toMatchObject({ video: { width: 64 } });

      let connections = 0;
      const server = createServer((socket) => {
        connections += 1;
        socket.destroy();
      });
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      const { port } = server.address() as { port: number };
      const playlist = path.join(dir, 'disfarce.mp4');
      await writeFile(
        playlist,
        `#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nhttp://127.0.0.1:${port}/seg.ts\n#EXT-X-ENDLIST\n`,
      );
      await expect(probeMedia(playlist)).rejects.toMatchObject({ code: 'PROBE_FAILED' });
      await new Promise((done) => setTimeout(done, 200));
      server.close();
      expect(connections).toBe(0);
    },
    30_000,
  );
});
