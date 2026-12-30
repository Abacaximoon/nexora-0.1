/** Tipos e regras puras da Caixa de entrada (contrato de apps/api/src/inbox). */

import { plural } from '@/lib/format';
import type { InboxStatus } from '@/lib/types';

export type { InboxStatus };
export type InboxType = 'MOVIE' | 'SERIES';

export interface ProbeInfo {
  container?: string | null;
  durationSeconds?: number | null;
  bitrate?: number | null;
  video?: {
    codec?: string | null;
    width?: number | null;
    height?: number | null;
    frameRate?: number | null;
    hdrFormat?: string | null;
  } | null;
  audio?: { codec?: string | null; language?: string | null; channels?: number | null }[];
  subtitles?: { codec?: string | null; format?: string | null; language?: string | null }[];
}

export interface Suggestion {
  type?: string | null;
  title?: string | null;
  originalTitle?: string | null;
  year?: number | null;
  overview?: string | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  absoluteNumber?: number | null;
  confidence?: number | null;
  conflict?: 'DUPLICATE';
  probe?: ProbeInfo | null;
}

export interface InboxItem {
  id: string;
  fileName: string;
  relativePath: string;
  bytes: number;
  status: InboxStatus;
  /** Salvar sugestão e reprocessar. */
  canEdit: boolean;
  /** Importar e ignorar. */
  canDecide: boolean;
  canRestore: boolean;
  source: 'UPLOAD' | 'STORAGE';
  libraryId: string | null;
  libraryName: string | null;
  uploadSessionId: string | null;
  mediaItemId: string | null;
  probeAvailable: boolean;
  previewAvailable: boolean;
  suggestion: Suggestion | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export const STATUS_META: Record<InboxStatus, { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' }> = {
  NEW: { label: 'Novo', tone: 'info' },
  MATCHED: { label: 'Identificado', tone: 'success' },
  NEEDS_REVIEW: { label: 'Precisa de revisão', tone: 'warning' },
  IMPORTED: { label: 'Importado', tone: 'success' },
  IGNORED: { label: 'Ignorado', tone: 'neutral' },
};

export const isOpen = (status: InboxStatus) => status !== 'IMPORTED' && status !== 'IGNORED';

export function suggestionSummary(suggestion: Suggestion | null): string | null {
  if (!suggestion?.title) return null;
  const parts = [suggestion.title];
  if (suggestion.year) parts.push(`(${suggestion.year})`);
  if (suggestion.type === 'SERIES') {
    const pad = (value: number) => String(value).padStart(2, '0');
    const season = suggestion.seasonNumber;
    const episode = suggestion.episodeNumber;
    const code = `${season != null ? `T${pad(season)}` : ''}${episode != null ? `E${pad(episode)}` : ''}`;
    if (code) parts.push(`· ${code}`);
  }
  return parts.join(' ');
}

export interface InboxForm {
  type: InboxType;
  title: string;
  originalTitle: string;
  year: string;
  overview: string;
  season: string;
  episode: string;
  absolute: string;
  libraryId: string;
  organize: boolean;
  keepOriginalName: boolean;
  versionLabel: string;
}

const text = (value: number | null | undefined) => (value == null ? '' : String(value));

export function formFrom(item: InboxItem, fallbackLibraryId = ''): InboxForm {
  const suggestion = item.suggestion ?? {};
  return {
    type: suggestion.type === 'SERIES' ? 'SERIES' : 'MOVIE',
    title: suggestion.title ?? '',
    originalTitle: suggestion.originalTitle ?? '',
    year: text(suggestion.year),
    overview: suggestion.overview ?? '',
    season: text(suggestion.seasonNumber),
    episode: text(suggestion.episodeNumber),
    absolute: text(suggestion.absoluteNumber),
    libraryId: item.libraryId ?? fallbackLibraryId,
    // Arquivos já em disco ficam onde estão, a menos que o usuário peça o contrário.
    organize: item.source === 'UPLOAD',
    keepOriginalName: false,
    versionLabel: '',
  };
}

export type FormErrors = Partial<Record<keyof InboxForm, string>>;

const NUMBERS = {
  year: { min: 1870, max: 2200 },
  season: { min: 0, max: 999 },
  episode: { min: 1, max: 100_000 },
  absolute: { min: 1, max: 100_000 },
} as const;

const toNumber = (value: string) => (value.trim() === '' ? undefined : Number(value));

/** `commit` exige os campos obrigatórios; `save` só recusa valores inválidos. */
export function validate(form: InboxForm, action: 'save' | 'commit'): FormErrors {
  const errors: FormErrors = {};
  const names = form.type === 'SERIES' ? (['year', 'season', 'episode', 'absolute'] as const) : (['year'] as const);
  for (const name of names) {
    const value = toNumber(form[name]);
    const { min, max } = NUMBERS[name];
    if (value !== undefined && (!Number.isInteger(value) || value < min || value > max)) {
      errors[name] = `Use um número inteiro de ${min} a ${max}.`;
    }
  }
  if (action === 'commit') {
    if (!form.title.trim()) errors.title = 'Informe o título.';
    if (!form.libraryId) errors.libraryId = 'Escolha a biblioteca de destino.';
    if (form.type === 'SERIES') {
      if (!form.season.trim()) errors.season = 'Informe a temporada.';
      if (!form.episode.trim()) errors.episode = 'Informe o episódio.';
    }
  }
  return errors;
}

/** Só campos preenchidos; temporada e episódio apenas para séries. */
function fields(form: InboxForm) {
  const entries = {
    type: form.type,
    title: form.title.trim() || undefined,
    originalTitle: form.originalTitle.trim() || undefined,
    year: toNumber(form.year),
    overview: form.overview.trim() || undefined,
    libraryId: form.libraryId || undefined,
    ...(form.type === 'SERIES'
      ? {
          seasonNumber: toNumber(form.season),
          episodeNumber: toNumber(form.episode),
          absoluteNumber: toNumber(form.absolute),
        }
      : {}),
  };
  return Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined));
}

export const patchPayload = (form: InboxForm) => ({ suggestion: fields(form) });

export function commitPayload(form: InboxForm) {
  return {
    ...fields(form),
    organize: form.organize,
    ...(form.organize ? { keepOriginalName: form.keepOriginalName } : {}),
    ...(form.versionLabel.trim() ? { versionLabel: form.versionLabel.trim() } : {}),
  };
}

export function technicalRows(item: InboxItem): [string, string][] {
  const probe = item.suggestion?.probe;
  if (!probe) return [];
  const video = probe.video;
  const join = (values: (string | null | undefined | false)[]) => values.filter(Boolean).join(' · ');
  const tracks = (list: { codec?: string | null; format?: string | null; language?: string | null; channels?: number | null }[] = []) =>
    list
      .map((track) =>
        join([track.codec ?? track.format, track.language, track.channels ? plural(track.channels, 'canal', 'canais') : null]),
      )
      .filter(Boolean)
      .join('; ');
  const rows: [string, string | null | undefined][] = [
    ['Contêiner', probe.container],
    ['Resolução', video?.width && video.height ? `${video.width}×${video.height}` : null],
    ['Vídeo', join([video?.codec, video?.hdrFormat, video?.frameRate ? `${Math.round(video.frameRate * 100) / 100} fps` : null])],
    ['Taxa de bits', probe.bitrate ? `${(probe.bitrate / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} Mb/s` : null],
    ['Áudio', tracks(probe.audio)],
    ['Legendas', tracks(probe.subtitles)],
  ];
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}
