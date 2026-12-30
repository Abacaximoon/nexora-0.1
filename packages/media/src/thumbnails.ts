import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { MediaError } from './errors';

export const THUMBNAIL_PRESETS = {
  still: { width: 640, height: 360 },
  backdrop: { width: 1280, height: 720 },
  poster: { width: 480, height: 720 },
} as const;

export type ThumbnailPresetName = keyof typeof THUMBNAIL_PRESETS;

export interface ThumbnailPreset {
  width: number;
  height: number;
}

/** Usado quando a duração não é conhecida: cedo o bastante para quase qualquer vídeo. */
const FALLBACK_SECONDS = 5;

/** FNV-1a de 32 bits: hash simples e estável entre processos e versões do Node. */
function fnv1a(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Momento "aleatório", porém determinístico: o mesmo seed (item) sempre escolhe o mesmo quadro e
 * itens diferentes caem em momentos diferentes. Fica entre 15% e 80% da duração, longe de
 * aberturas e créditos, e nunca a menos de 0,5 s do fim.
 */
export function pickThumbnailTime(durationSeconds: number | null | undefined, seed: string): number {
  if (!durationSeconds || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return FALLBACK_SECONDS;
  const fraction = 0.15 + (fnv1a(seed) / 0xffffffff) * 0.65;
  const rounded = Math.round(fraction * durationSeconds * 10) / 10;
  return Math.min(Math.max(rounded, 0), Math.max(0, durationSeconds - 0.5));
}

export interface ThumbnailOptions {
  ffmpegPath?: string;
  timestampSeconds: number;
  preset: ThumbnailPreset;
  timeoutMs?: number;
}

const failed = () => new MediaError('THUMBNAIL_FAILED', 'Não foi possível gerar a miniatura.');
const unavailable = () => new MediaError('FFMPEG_UNAVAILABLE', 'FFmpeg não está disponível no servidor.');

/**
 * Extrai um quadro em JPEG, cortado no formato do preset. Sem shell e sem protocolos além de
 * `file`; o nome final só aparece com a imagem completa.
 */
export async function extractThumbnail(
  videoPath: string,
  outputPath: string,
  options: ThumbnailOptions,
): Promise<void> {
  const { timestampSeconds, preset } = options;
  if (!path.isAbsolute(videoPath) || !path.isAbsolute(outputPath)) throw failed();
  if (!Number.isFinite(timestampSeconds) || timestampSeconds < 0) throw failed();
  const { width, height } = preset;
  if (![width, height].every((value) => Number.isInteger(value) && value > 0)) throw failed();

  const { dir, name } = path.parse(outputPath);
  const temporary = path.join(dir, `${name}.tmp-${randomUUID()}.jpg`);
  const binary = options.ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg';
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    // Antes de -i: salta direto para o ponto, sem decodificar o começo do vídeo.
    '-ss', String(timestampSeconds),
    '-threads', '1',
    // Conteúdo disfarçado (ex.: playlist HLS com nome .mp4) não pode abrir rede nem outros protocolos.
    '-protocol_whitelist', 'file',
    '-i', videoPath,
    '-frames:v', '1', '-an', '-sn', '-dn',
    '-filter_threads', '1', '-threads', '1',
    '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`,
    '-q:v', '4', '-update', '1',
    temporary,
  ];

  try {
    await mkdir(dir, { recursive: true });
    await new Promise<void>((resolve, reject) => {
      execFile(
        binary,
        args,
        {
          timeout: options.timeoutMs ?? 60_000,
          maxBuffer: 1024 * 1024,
          windowsHide: true,
          killSignal: 'SIGKILL',
        },
        (error) => {
          if (!error) return resolve();
          reject(
            (error as NodeJS.ErrnoException).code === 'ENOENT'
              ? unavailable()
              : failed(),
          );
        },
      );
    });
    // Saltar além do fim termina sem erro e sem arquivo.
    if (!(await stat(temporary)).size) throw failed();
    await rename(temporary, outputPath);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    // Erros do sistema de arquivos trazem caminhos do servidor: não saem daqui.
    throw error instanceof MediaError ? error : failed();
  }
}

/*
 * Seleção do quadro representativo. O job THUMBNAIL já roda em prioridade baixa; para limitar a CPU,
 * os candidatos são analisados um por vez, com uma thread do FFmpeg e em resolução pequena.
 */

/** Trecho descartado nas pontas (aberturas, vinhetas e créditos): 8% no começo e 12% no fim... */
const WINDOW_START = 0.08;
const WINDOW_END = 0.88;
/** ...com no mínimo estes segundos de cada lado. */
const MIN_HEAD_SECONDS = 3;
const MIN_TAIL_SECONDS = 8;
/** Abaixo desta duração os mínimos acima comeriam o vídeo: usa-se 10%–90%. */
const SHORT_VIDEO_SECONDS = 20;
const CANDIDATES = 6;
/** Candidatos mais próximos que isto seriam praticamente o mesmo quadro. */
const MIN_SPACING_SECONDS = 0.5;

/** Grande o bastante para o desfoque ainda ser mensurável; 57 kB por quadro. */
export const ANALYSIS_WIDTH = 320;
export const ANALYSIS_HEIGHT = 180;
const ANALYSIS_TIMEOUT_MS = 15_000;

/*
 * Limiares (luma 0–255, quadro reduzido para a análise), calibrados com vídeos sintéticos 640×360:
 * preto puro tem brilho, desvio e nitidez 0; padrões nítidos (testsrc2, smptebars, mandelbrot) têm
 * variância do Laplaciano entre 300 e 550; testsrc2 com gblur sigma 3, 6 e 12 cai para ~27, ~5 e
 * ~1,6. Faixas claras sobre preto ficam nítidas (~850), mas com 99% do quadro escuro.
 */
const MIN_BRIGHTNESS = 18;
const MIN_CONTRAST = 8;
const MIN_SHARPNESS = 20;
/** Luma considerada "fundo escuro" e a fração do quadro que indica créditos ou cena sem luz. */
const DARK_LEVEL = 32;
const MAX_DARK_RATIO = 0.75;
/** Fração numa única faixa de 16 níveis: fundo liso (cartela ou créditos sobre cor sólida). */
const MAX_DOMINANT_RATIO = 0.75;

export interface FrameMetrics {
  brightness: number;
  contrast: number;
  /** Variância do Laplaciano: cai muito em quadros desfocados. */
  sharpness: number;
  darkRatio: number;
  dominantRatio: number;
}

export interface FrameScore extends FrameMetrics {
  rejected: boolean;
  score: number;
}

/** Pontua um quadro em escala de cinza (um byte por pixel, linha a linha). */
export function scoreFrame(pixels: Uint8Array, width: number, height: number): FrameScore {
  const total = width * height;
  const histogram = new Array<number>(16).fill(0);
  let sum = 0;
  let squares = 0;
  let dark = 0;
  for (let i = 0; i < total; i += 1) {
    const value = pixels[i]!;
    sum += value;
    squares += value * value;
    if (value < DARK_LEVEL) dark += 1;
    histogram[value >> 4]! += 1;
  }
  let edges = 0;
  let edgeSquares = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const value = 4 * pixels[i]! - pixels[i - 1]! - pixels[i + 1]! - pixels[i - width]! - pixels[i + width]!;
      edges += value;
      edgeSquares += value * value;
    }
  }
  const inner = Math.max(1, (width - 2) * (height - 2));
  const brightness = sum / total;
  const contrast = Math.sqrt(Math.max(0, squares / total - brightness ** 2));
  const sharpness = Math.max(0, edgeSquares / inner - (edges / inner) ** 2);
  const darkRatio = dark / total;
  const dominantRatio = Math.max(...histogram) / total;
  const rejected =
    brightness < MIN_BRIGHTNESS ||
    contrast < MIN_CONTRAST ||
    sharpness < MIN_SHARPNESS ||
    darkRatio > MAX_DARK_RATIO ||
    dominantRatio > MAX_DOMINANT_RATIO;
  // Nitidez em escala logarítmica e limitada: ruído ou letreiros não vencem só por terem mais bordas.
  const score =
    0.6 * Math.min(1, Math.log10(1 + sharpness) / 3.5) +
    0.3 * Math.min(1, contrast / 64) +
    0.1 * Math.min(1, brightness / 80) -
    0.3 * Math.max(0, darkRatio - 0.4);
  return { brightness, contrast, sharpness, darkRatio, dominantRatio, rejected, score };
}

/** Do melhor para o pior: aceitos antes dos rejeitados; empate fica com o mais cedo. */
export function rankFrames<T extends { timestampSeconds: number; rejected: boolean; score: number }>(
  frames: readonly T[],
): T[] {
  return [...frames].sort(
    (a, b) =>
      Number(a.rejected) - Number(b.rejected) || b.score - a.score || a.timestampSeconds - b.timestampSeconds,
  );
}

/**
 * Momentos a analisar, espalhados pela janela útil do vídeo. O seed desloca a grade de forma
 * determinística. Sem duração conhecida há um único candidato.
 */
export function thumbnailCandidates(
  durationSeconds: number | null | undefined,
  seed: string,
  count: number = CANDIDATES,
): number[] {
  if (!durationSeconds || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return [pickThumbnailTime(durationSeconds, seed)];
  }
  const short = durationSeconds < SHORT_VIDEO_SECONDS;
  const last = Math.max(0, durationSeconds - 0.5);
  const end = Math.min(
    short ? durationSeconds * 0.9 : Math.min(durationSeconds * WINDOW_END, durationSeconds - MIN_TAIL_SECONDS),
    last,
  );
  const start = Math.min(
    short ? durationSeconds * 0.1 : Math.max(durationSeconds * WINDOW_START, MIN_HEAD_SECONDS),
    end,
  );
  const total = Math.max(1, Math.min(Math.floor(count), Math.floor((end - start) / MIN_SPACING_SECONDS) + 1));
  const step = (end - start) / total;
  // [0, 1): o último candidato nunca passa do fim da janela.
  const offset = fnv1a(seed) / 0x100000000;
  const times = Array.from({ length: total }, (_, i) => {
    const rounded = Math.round((start + (i + offset) * step) * 10) / 10;
    return Math.min(Math.max(rounded, 0), last);
  });
  return [...new Set(times)];
}

/** Quadro reduzido em cinza, pela saída padrão. null quando não há quadro naquele ponto. */
async function analysisFrame(
  binary: string,
  videoPath: string,
  timestampSeconds: number,
  timeoutMs: number,
): Promise<Buffer | null> {
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-ss', String(timestampSeconds),
    '-threads', '1',
    '-protocol_whitelist', 'file',
    '-i', videoPath,
    '-frames:v', '1', '-an', '-sn', '-dn',
    '-filter_threads', '1', '-threads', '1',
    '-vf', `scale=${ANALYSIS_WIDTH}:${ANALYSIS_HEIGHT},format=gray`,
    '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
  ];
  return new Promise((resolve, reject) => {
    execFile(
      binary,
      args,
      { encoding: 'buffer', timeout: timeoutMs, maxBuffer: 1024 * 1024, windowsHide: true, killSignal: 'SIGKILL' },
      (error, stdout) => {
        if (error && (error as NodeJS.ErrnoException).code === 'ENOENT') return reject(unavailable());
        resolve(!error && stdout.length === ANALYSIS_WIDTH * ANALYSIS_HEIGHT ? stdout : null);
      },
    );
  });
}

export interface RepresentativeThumbnailOptions {
  ffmpegPath?: string;
  preset: ThumbnailPreset;
  seed: string;
  durationSeconds: number | null | undefined;
  timeoutMs?: number;
  /** Quantidade de momentos analisados (testes). */
  candidates?: number;
  /** Reaproveita a análise entre presets do mesmo vídeo e seed (capa e fundo). */
  analysisCache?: Map<string, number[]>;
}

/**
 * Como extractThumbnail, mas escolhe o instante: analisa alguns momentos do vídeo e evita quadros
 * pretos, chapados, desfocados e as pontas (créditos). Devolve o instante usado.
 */
export async function extractRepresentativeThumbnail(
  videoPath: string,
  outputPath: string,
  options: RepresentativeThumbnailOptions,
): Promise<number> {
  const { preset, seed, durationSeconds, timeoutMs } = options;
  if (!path.isAbsolute(videoPath) || !path.isAbsolute(outputPath)) throw failed();
  const binary = options.ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg';

  const key = JSON.stringify([videoPath, seed, durationSeconds, options.candidates]);
  let ranked = options.analysisCache?.get(key);
  if (!ranked) {
    const frames: (FrameScore & { timestampSeconds: number })[] = [];
    for (const timestampSeconds of thumbnailCandidates(durationSeconds, seed, options.candidates)) {
      const pixels = await analysisFrame(
        binary,
        videoPath,
        timestampSeconds,
        Math.min(timeoutMs ?? ANALYSIS_TIMEOUT_MS, ANALYSIS_TIMEOUT_MS),
      );
      if (pixels) frames.push({ timestampSeconds, ...scoreFrame(pixels, ANALYSIS_WIDTH, ANALYSIS_HEIGHT) });
    }
    ranked = rankFrames(frames).map((frame) => frame.timestampSeconds);
    options.analysisCache?.set(key, ranked);
  }

  // Último recurso: o momento único de antes e o começo (duração errada ou índice ruim).
  const attempts = new Set([...ranked, pickThumbnailTime(durationSeconds, seed), 0]);
  for (const timestampSeconds of attempts) {
    try {
      await extractThumbnail(videoPath, outputPath, { ffmpegPath: binary, timestampSeconds, preset, timeoutMs });
      return timestampSeconds;
    } catch (error) {
      if (!(error instanceof MediaError) || error.code !== 'THUMBNAIL_FAILED') throw error;
    }
  }
  throw failed();
}
