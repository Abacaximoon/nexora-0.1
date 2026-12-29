import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractThumbnail, pickThumbnailTime, THUMBNAIL_PRESETS } from '../src/thumbnails';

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
  dir = await mkdtemp(path.join(tmpdir(), 'nexora-thumb-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('momento do quadro', () => {
  it('é determinístico por seed e varia entre itens', () => {
    expect(pickThumbnailTime(3600, 'a:still')).toBe(pickThumbnailTime(3600, 'a:still'));
    const times = new Set(Array.from({ length: 20 }, (_, i) => pickThumbnailTime(3600, `item-${i}:still`)));
    expect(times.size).toBeGreaterThan(10);
  });

  it('fica entre 15% e 80% da duração, com precisão de 0,1 s', () => {
    for (let i = 0; i < 500; i += 1) {
      const time = pickThumbnailTime(1000, `seed-${i}`);
      expect(time).toBeGreaterThanOrEqual(150);
      expect(time).toBeLessThanOrEqual(800);
      expect(Math.abs(time * 10 - Math.round(time * 10))).toBeLessThan(1e-6);
    }
  });

  it('limita vídeos curtos e usa 5 s quando a duração é desconhecida', () => {
    for (const duration of [0.2, 0.5, 0.6, 1, 2]) {
      const time = pickThumbnailTime(duration, 'curto');
      expect(time).toBeGreaterThanOrEqual(0);
      expect(time).toBeLessThanOrEqual(Math.max(0, duration - 0.5));
    }
    for (const unknown of [null, undefined, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(pickThumbnailTime(unknown, 'x')).toBe(5);
    }
  });
});

describe('extração', () => {
  const preset = THUMBNAIL_PRESETS.still;

  it('recusa caminhos relativos e tempo inválido sem executar nada', async () => {
    const output = path.join(dir, 'a.jpg');
    for (const [video, target, timestampSeconds] of [
      ['video.mp4', output, 1],
      [path.join(dir, 'video.mp4'), 'a.jpg', 1],
      [path.join(dir, 'video.mp4'), output, -1],
    ] as const) {
      await expect(extractThumbnail(video, target, { timestampSeconds, preset })).rejects.toMatchObject({
        code: 'THUMBNAIL_FAILED',
      });
    }
    expect(calls).toEqual([]);
  });

  it('restringe protocolos antes da entrada e avisa quando o FFmpeg não existe', async () => {
    const video = path.join(dir, 'a.mp4');
    await writeFile(video, 'x');
    await expect(
      extractThumbnail(video, path.join(dir, 'out', 'a.jpg'), {
        ffmpegPath: path.join(dir, 'inexistente'),
        timestampSeconds: 1.5,
        preset,
      }),
    ).rejects.toMatchObject({ code: 'FFMPEG_UNAVAILABLE' });
    const args = calls[0]!;
    const input = args.indexOf('-i');
    expect(args.slice(input - 2, input + 2)).toEqual(['-protocol_whitelist', 'file', '-i', video]);
    expect(args[args.indexOf('-ss') + 1]).toBe('1.5');
    expect(args.at(-1)).toMatch(/a\.tmp-[0-9a-f-]{36}\.jpg$/);
  });

  // Precisa de FFmpeg real: defina FFMPEG_PATH e FFPROBE_PATH.
  it.skipIf(!FFMPEG_PATH || !FFPROBE_PATH)(
    'gera JPEG no tamanho do preset, sem sobras nem caminhos na mensagem de erro',
    async () => {
      const video = path.join(dir, 'video.mp4');
      execFileSync(FFMPEG_PATH!, [
        '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=4:size=320x240:rate=10',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video,
      ]);
      const out = path.join(dir, 'thumbs');
      for (const [name, size] of Object.entries(THUMBNAIL_PRESETS)) {
        const target = path.join(out, `${name}.jpg`);
        await extractThumbnail(video, target, {
          ffmpegPath: FFMPEG_PATH,
          timestampSeconds: pickThumbnailTime(4, name),
          preset: size,
        });
        expect([...(await readFile(target)).subarray(0, 2)]).toEqual([0xff, 0xd8]);
        const info = execFileSync(FFPROBE_PATH!, [
          '-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', target,
        ]);
        expect(info.toString().trim()).toBe(`${size.width},${size.height}`);
      }

      const broken = path.join(dir, 'quebrado.mp4');
      await writeFile(broken, 'isto nao e um video');
      for (const [source, timestampSeconds] of [[broken, 1], [video, 999]] as const) {
        const error = await extractThumbnail(source, path.join(out, 'falha.jpg'), {
          ffmpegPath: FFMPEG_PATH,
          timestampSeconds,
          preset,
        }).catch((e: unknown) => e as Error & { code: string });
        expect(error).toMatchObject({ code: 'THUMBNAIL_FAILED' });
        expect((error as Error).message).not.toContain(dir);
      }
      expect((await readdir(out)).sort()).toEqual(['backdrop.jpg', 'poster.jpg', 'still.jpg']);
    },
    60_000,
  );

  it.skipIf(!FFMPEG_PATH)(
    'não acessa a rede por um .mp4 que é playlist',
    async () => {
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
      await expect(
        extractThumbnail(playlist, path.join(dir, 'p.jpg'), { ffmpegPath: FFMPEG_PATH, timestampSeconds: 0, preset }),
      ).rejects.toMatchObject({ code: 'THUMBNAIL_FAILED' });
      await new Promise((done) => setTimeout(done, 200));
      server.close();
      expect(connections).toBe(0);
    },
    30_000,
  );
});
