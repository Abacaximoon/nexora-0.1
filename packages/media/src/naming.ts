import { extensionOf, isVideoFile } from './formats';

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const MAX_SEGMENT_BYTES = 180;

function truncateBytes(value: string, max: number): string {
  let out = '';
  let size = 0;
  for (const char of value) {
    size += Buffer.byteLength(char);
    if (size > max) break;
    out += char;
  }
  return out;
}

/** Um único componente de caminho, válido em Linux e Windows. */
export function sanitizeFileSegment(value: string, fallback = 'sem-nome', maxBytes = MAX_SEGMENT_BYTES): string {
  const cleaned = value
    .normalize('NFC')
    // Controles, separadores, reservados do Windows e marcas bidirecionais.
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s*[:]\s*/g, ' - ')
    .replace(/[\\/<>"|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Sem pontos no início (oculto, "." e "..") nem pontos/espaços no fim (Windows).
  const safe = truncateBytes(cleaned, maxBytes).replace(/^[.\s]+|[.\s]+$/g, '');
  if (!safe) return fallback;
  return RESERVED.test(safe.split('.')[0]!) ? `_${safe}` : safe;
}

export function sanitizeVideoFileName(name: string): string {
  const extension = extensionOf(name);
  if (!isVideoFile(name)) throw new Error('Extensão de vídeo não suportada.');
  const stem = name.slice(0, -(extension.length + 1));
  return `${sanitizeFileSegment(stem, 'video', MAX_SEGMENT_BYTES - 10)}.${extension}`;
}

export function qualityLabel(video: { width: number; height: number; hdrFormat: string | null }): string {
  const { width, height } = video;
  // Considera a largura para vídeos com barras cortadas (ex.: 1920x800).
  const base =
    width >= 3200 || height >= 1800
      ? '4K'
      : width >= 2200 || height >= 1300
        ? '1440p'
        : width >= 1700 || height >= 1000
          ? '1080p'
          : width >= 1100 || height >= 700
            ? '720p'
            : height >= 560
              ? '576p'
              : height >= 400
                ? '480p'
                : 'SD';
  return video.hdrFormat ? `${base} ${video.hdrFormat === 'Dolby Vision' ? 'DV' : 'HDR'}` : base;
}

export interface MovieNameInput {
  title: string;
  year: number | null;
  quality: string;
  extension: string;
}

export function buildMovieRelativePath({ title, year, quality, extension }: MovieNameInput): string {
  const base = sanitizeFileSegment(`${title}${year ? ` (${year})` : ''}`, 'Filme', 140);
  return `${base}/${sanitizeFileSegment(`${base} - ${quality}`, base, 160)}.${extension}`;
}

export interface EpisodeNameInput {
  series: string;
  season: number;
  episode: number;
  episodeTitle?: string | null;
  extension: string;
}

export function buildEpisodeRelativePath(input: EpisodeNameInput): string {
  const series = sanitizeFileSegment(input.series, 'Série', 100);
  const pad = (value: number) => String(value).padStart(2, '0');
  const suffix = input.episodeTitle ? ` - ${input.episodeTitle}` : '';
  const file = sanitizeFileSegment(
    `${series} - S${pad(input.season)}E${pad(input.episode)}${suffix}`,
    series,
    170,
  );
  return `${series}/Temporada ${pad(input.season)}/${file}.${input.extension}`;
}

/** Título do episódio em nomes como "Série - S01E01 - Título.mkv". */
export function extractEpisodeTitle(fileName: string): string | null {
  const stem = fileName.replace(/\.[a-z0-9]{1,8}$/i, '');
  const match = /(?:S\d{1,2}\s*E\d{1,4}|\b\d{1,2}x\d{2,3})\s+-\s+(.+)$/i.exec(stem);
  const title = match?.[1]
    ?.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\b(480p|720p|1080p|2160p|4k|web-?dl|bluray|webrip|x26[45]|hevc)\b.*$/i, '')
    .replace(/[\s\-_.]+$/, '')
    .trim();
  return title || null;
}
