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
    // Conteúdo disfarçado (ex.: playlist HLS com nome .mp4) não pode abrir rede nem outros protocolos.
    '-protocol_whitelist', 'file',
    '-i', videoPath,
    '-frames:v', '1', '-an', '-sn', '-dn',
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
              ? new MediaError('FFMPEG_UNAVAILABLE', 'FFmpeg não está disponível no servidor.')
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
