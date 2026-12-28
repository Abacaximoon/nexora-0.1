import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { MediaError } from './errors';

export interface VideoStream {
  codec: string;
  width: number;
  height: number;
  pixFmt: string | null;
  hdrFormat: 'HDR10' | 'HLG' | 'Dolby Vision' | null;
  frameRate: number | null;
  profile: string | null;
}

export interface AudioStream {
  index: number;
  codec: string;
  channels: number | null;
  channelLayout: string | null;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  bitrate: number | null;
}

export interface SubtitleStream {
  index: number;
  codec: string;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  isForced: boolean;
}

export interface ChapterInfo {
  startSeconds: number;
  endSeconds: number | null;
  title: string | null;
}

export interface ProbeResult {
  container: string;
  durationSeconds: number | null;
  bitrate: number | null;
  sizeBytes: number;
  video: VideoStream;
  audio: AudioStream[];
  subtitles: SubtitleStream[];
  chapters: ChapterInfo[];
}

interface RawStream {
  index?: number;
  codec_type?: string;
  codec_name?: string;
  profile?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  color_transfer?: string;
  channels?: number;
  channel_layout?: string;
  bit_rate?: string;
  side_data_list?: { side_data_type?: string }[];
  disposition?: Record<string, number | undefined>;
  tags?: Record<string, string>;
}

interface RawProbe {
  format?: { format_name?: string; duration?: string; bit_rate?: string; size?: string };
  streams?: RawStream[];
  chapters?: { start_time?: string; end_time?: string; tags?: Record<string, string> }[];
}

const number = (value: unknown): number | null => {
  const parsed = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(parsed) ? parsed : null;
};

const text = (value: string | undefined): string | null => value?.trim().slice(0, 200) || null;

function frameRate(value: string | undefined): number | null {
  const [a, b] = (value ?? '').split('/').map(Number);
  return a && b ? Math.round((a / b) * 1000) / 1000 : null;
}

function hdrFormat(stream: RawStream): VideoStream['hdrFormat'] {
  if (stream.side_data_list?.some((d) => /dovi|dolby vision/i.test(d.side_data_type ?? ''))) {
    return 'Dolby Vision';
  }
  if (stream.color_transfer === 'smpte2084') return 'HDR10';
  if (stream.color_transfer === 'arib-std-b67') return 'HLG';
  return null;
}

/** Converte a saída JSON do ffprobe no formato normalizado. */
export function parseProbe(raw: RawProbe, filePath: string, sizeBytes: number): ProbeResult {
  const formats = (raw.format?.format_name ?? '').split(',');
  // Playlists apontam para outros arquivos; nenhum formato de vídeo aceito é uma.
  if (formats.includes('hls') || formats.includes('concat')) {
    throw new MediaError('PROBE_FAILED', 'Playlists não são aceitas como arquivo de vídeo.');
  }
  const streams = raw.streams ?? [];
  // Capas embutidas aparecem como vídeo com disposition attached_pic.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!video?.width || !video.height) {
    throw new MediaError('NO_VIDEO_STREAM', 'O arquivo não contém uma faixa de vídeo compatível.');
  }
  const extension = path.extname(filePath).slice(1).toLowerCase();
  const language = (s: RawStream) => {
    const value = text(s.tags?.language);
    return value === 'und' ? null : value;
  };

  return {
    // format_name lista famílias (ex.: "mov,mp4,m4a"); a extensão desambigua.
    container: formats.includes(extension) || !formats[0] ? extension : formats[0],
    durationSeconds: number(raw.format?.duration),
    bitrate: number(raw.format?.bit_rate),
    sizeBytes,
    video: {
      codec: video.codec_name ?? 'unknown',
      width: video.width,
      height: video.height,
      pixFmt: video.pix_fmt ?? null,
      hdrFormat: hdrFormat(video),
      frameRate: frameRate(video.avg_frame_rate) ?? frameRate(video.r_frame_rate),
      profile: text(video.profile),
    },
    audio: streams
      .filter((s) => s.codec_type === 'audio')
      .map((s) => ({
        index: s.index ?? 0,
        codec: s.codec_name ?? 'unknown',
        channels: s.channels ?? null,
        channelLayout: text(s.channel_layout),
        language: language(s),
        title: text(s.tags?.title),
        isDefault: s.disposition?.default === 1,
        bitrate: number(s.bit_rate),
      })),
    subtitles: streams
      .filter((s) => s.codec_type === 'subtitle')
      .map((s) => ({
        index: s.index ?? 0,
        codec: s.codec_name ?? 'unknown',
        language: language(s),
        title: text(s.tags?.title),
        isDefault: s.disposition?.default === 1,
        isForced: s.disposition?.forced === 1,
      })),
    chapters: (raw.chapters ?? []).slice(0, 1000).map((c) => ({
      startSeconds: number(c.start_time) ?? 0,
      endSeconds: number(c.end_time),
      title: text(c.tags?.title),
    })),
  };
}

export interface ProbeOptions {
  ffprobePath?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Nome original, quando o arquivo analisado tem outra extensão. */
  fileName?: string;
}

/** Executa o ffprobe sem shell; o caminho é sempre um argumento separado. */
export async function probeMedia(filePath: string, options: ProbeOptions = {}): Promise<ProbeResult> {
  if (!path.isAbsolute(filePath)) throw new MediaError('PROBE_FAILED', 'Caminho de mídia inválido.');
  const info = await stat(filePath);
  const binary = options.ffprobePath || process.env.FFPROBE_PATH || 'ffprobe';
  const args = [
    '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', '-show_chapters',
    // Conteúdo disfarçado (ex.: playlist HLS com nome .mp4) não pode abrir rede nem outros protocolos.
    '-protocol_whitelist', 'file',
    filePath,
  ];

  const output = await new Promise<string>((resolve, reject) => {
    execFile(
      binary,
      args,
      {
        timeout: options.timeoutMs ?? 120_000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        signal: options.signal,
        killSignal: 'SIGKILL',
      },
      (error, stdout) => {
        if (!error) return resolve(stdout);
        reject(
          (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? new MediaError('FFMPEG_UNAVAILABLE', 'FFprobe não está disponível no servidor.')
            : new MediaError('PROBE_FAILED', 'Não foi possível analisar o arquivo (corrompido ou incompatível).'),
        );
      },
    );
  });

  let raw: RawProbe;
  try {
    raw = JSON.parse(output) as RawProbe;
  } catch {
    throw new MediaError('PROBE_FAILED', 'Resposta inválida do FFprobe.');
  }
  return parseProbe(raw, options.fileName ?? filePath, info.size);
}
