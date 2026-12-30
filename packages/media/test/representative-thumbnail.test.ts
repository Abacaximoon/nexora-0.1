import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  extractRepresentativeThumbnail,
  pickThumbnailTime,
  rankFrames,
  scoreFrame,
  THUMBNAIL_PRESETS,
  thumbnailCandidates,
} from '../src/thumbnails';

describe('candidatos', () => {
  it('ficam dentro da janela, em ordem e de forma determinística', () => {
    for (let i = 0; i < 200; i += 1) {
      const times = thumbnailCandidates(1000, `seed-${i}`);
      expect(times).toHaveLength(6);
      expect(times).toEqual(thumbnailCandidates(1000, `seed-${i}`));
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(times[0]).toBeGreaterThanOrEqual(80);
      expect(times.at(-1)).toBeLessThanOrEqual(880);
    }
    expect(thumbnailCandidates(1000, 'a')).not.toEqual(thumbnailCandidates(1000, 'b'));
    expect(thumbnailCandidates(1000, 'a', 3)).toHaveLength(3);
  });

  it('respeitam os mínimos das pontas e os vídeos curtos', () => {
    for (const [duration, start, end] of [[28, 3, 20], [10, 1, 9], [2, 0.2, 1.5]] as const) {
      const times = thumbnailCandidates(duration, 'x');
      expect(times.length).toBeGreaterThanOrEqual(3);
      for (const time of times) {
        expect(time).toBeGreaterThanOrEqual(start);
        expect(time).toBeLessThanOrEqual(end);
      }
    }
    for (const duration of [0.2, 0.5]) expect(thumbnailCandidates(duration, 'x')).toEqual([0]);
  });

  it('sem duração usam o comportamento anterior', () => {
    for (const unknown of [null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(thumbnailCandidates(unknown, 'x')).toEqual([pickThumbnailTime(unknown, 'x')]);
    }
  });
});

describe('pontuação', () => {
  const W = 64;
  const H = 36;
  const frame = (pixel: (x: number, y: number) => number) =>
    scoreFrame(Uint8Array.from({ length: W * H }, (_, i) => pixel(i % W, Math.floor(i / W))), W, H);
  const black = frame(() => 0);
  const flat = frame(() => 128);
  const blurred = frame((x) => 60 + x * 2);
  const credits = frame((x, y) => (y % 8 === 0 && x % 2 === 0 ? 235 : 0));
  const sharp = frame((x, y) => ((x >> 2) + (y >> 2)) % 2 ? 200 : 60);

  it('rejeita preto, chapado, desfocado e letreiro sobre preto', () => {
    for (const bad of [black, flat, blurred, credits]) expect(bad.rejected).toBe(true);
    expect(sharp.rejected).toBe(false);
    expect(blurred.sharpness).toBeLessThan(sharp.sharpness);
  });

  it('escolhe o aceito de maior nota e, se nenhum servir, o menos ruim', () => {
    const at = (timestampSeconds: number, score: typeof sharp) => ({ timestampSeconds, ...score });
    expect(rankFrames([at(1, black), at(2, credits), at(3, sharp)])[0]!.timestampSeconds).toBe(3);
    expect(rankFrames([at(1, black), at(2, blurred), at(3, flat)])[0]!.timestampSeconds).toBe(2);
    expect(rankFrames([])).toEqual([]);
  });
});

const fromEnv = process.env.FFMPEG_PATH;
const FFMPEG = fromEnv && existsSync(fromEnv) ? fromEnv : null;

describe.skipIf(!FFMPEG)('com FFmpeg real', () => {
  const preset = THUMBNAIL_PRESETS.still;
  let dir: string;
  const run = (args: string[]) => execFileSync(FFMPEG!, ['-v', 'error', '-nostdin', '-y', ...args]);

  /** Concatena trechos lavfi num MP4 sintético. */
  function video(name: string, segments: string[]) {
    const file = path.join(dir, name);
    const inputs = segments.flatMap((segment) => ['-f', 'lavfi', '-i', segment]);
    const labels = segments.map((_, i) => `[${i}:v]`).join('');
    run([
      ...inputs,
      '-filter_complex', `${labels}concat=n=${segments.length}:v=1:a=0,format=yuv420p[v]`,
      '-map', '[v]', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '10', file,
    ]);
    return file;
  }

  const size = 'size=640x360:rate=10';
  const scene = (seconds: number) => `testsrc2=${size}:duration=${seconds}`;
  const black = (seconds: number) => `color=c=black:${size}:duration=${seconds}`;
  /** Créditos simulados: faixas claras e finas sobre preto (sem depender de fontes). */
  const credits = (seconds: number) =>
    `${black(seconds)},drawbox=x=200:y=60:w=240:h=6:c=white:t=fill,drawbox=x=170:y=150:w=300:h=6:c=white:t=fill,` +
    'drawbox=x=220:y=240:w=200:h=6:c=white:t=fill';

  async function extract(source: string, duration: number | null, seed: string) {
    const output = path.join(dir, 'out', `${seed.replace(/\W/g, '_')}.jpg`);
    const time = await extractRepresentativeThumbnail(source, output, {
      ffmpegPath: FFMPEG!,
      preset,
      seed,
      durationSeconds: duration,
    });
    const candidates = thumbnailCandidates(duration, seed);
    console.info(
      `${path.basename(source)} seed=${seed} candidatos=${candidates.join(',')} escolhido=${time} ` +
        `jpeg=${(await stat(output)).size} B`,
    );
    return { output, time };
  }

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'nexora-best-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('evita o preto do começo e os créditos do fim', async () => {
    const source = video('creditos.mp4', [black(3), scene(20), credits(5)]);
    for (const seed of ['a:still', 'b:still', 'c:artwork', 'd:artwork']) {
      const { time, output } = await extract(source, 28, seed);
      expect(time).toBeGreaterThanOrEqual(3);
      expect(time).toBeLessThan(23);
      expect((await extractRepresentativeThumbnail(source, output, {
        ffmpegPath: FFMPEG!, preset, seed, durationSeconds: 28,
      }))).toBe(time);
    }
  }, 180_000);

  it('evita créditos e preto que caem dentro da janela', async () => {
    const source = video('meio.mp4', [black(20), scene(12), credits(28)]);
    const { time } = await extract(source, 60, 'meio:still');
    expect(time).toBeGreaterThanOrEqual(20);
    expect(time).toBeLessThan(32);
  }, 180_000);

  it('evita o trecho borrado', async () => {
    const source = video('borrado.mp4', [scene(8), `${scene(30)},gblur=sigma=12`, scene(22)]);
    for (const seed of ['a:still', 'b:still', 'c:still']) {
      const { time } = await extract(source, 60, seed);
      expect(time < 8 || time >= 38).toBe(true);
    }
  }, 180_000);

  it('gera para vídeo de 2 s, com JPEG no tamanho do preset e sem temporários', async () => {
    const source = video('curto.mp4', [`smptebars=${size}:duration=2`]);
    const { output } = await extract(source, 2, 'curto:still');
    const jpeg = await readFile(output);
    expect([...jpeg.subarray(0, 2), ...jpeg.subarray(-2)]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    // Um byte por pixel: o tamanho do arquivo confirma as dimensões decodificadas.
    const probe = path.join(dir, 'frame.raw');
    run(['-i', output, '-f', 'rawvideo', '-pix_fmt', 'gray', probe]);
    expect((await stat(probe)).size).toBe(preset.width * preset.height);
    expect((await readdir(path.dirname(output))).filter((name) => name.includes('.tmp-'))).toEqual([]);
  }, 60_000);

  it('duração errada ou desconhecida cai no começo do vídeo', async () => {
    const source = video('errado.mp4', [scene(2)]);
    expect((await extract(source, 5000, 'errado:still')).time).toBe(0);
    expect((await extract(source, null, 'semduracao:still')).time).toBe(0);
  }, 60_000);

  it('vídeo todo preto ainda gera o menos ruim', async () => {
    const source = video('preto.mp4', [black(30)]);
    await expect(extract(source, 30, 'preto:still')).resolves.toBeDefined();
  }, 60_000);

  it('arquivo inválido falha com THUMBNAIL_FAILED sem expor caminhos', async () => {
    const error = await extract(path.join(dir, 'nao-existe.mp4'), 30, 'x').catch((e: unknown) => e as Error);
    expect(error).toMatchObject({ code: 'THUMBNAIL_FAILED' });
    expect((error as Error).message).not.toContain(dir);
  }, 60_000);

  it('sem FFmpeg propaga FFMPEG_UNAVAILABLE', async () => {
    await expect(
      extractRepresentativeThumbnail(path.join(dir, 'a.mp4'), path.join(dir, 'a.jpg'), {
        ffmpegPath: path.join(dir, 'inexistente'),
        preset,
        seed: 's',
        durationSeconds: 60,
      }),
    ).rejects.toMatchObject({ code: 'FFMPEG_UNAVAILABLE' });
  });
});
