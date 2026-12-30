import { formatBytes, formatClock, plural } from '@/lib/format';
import type { MediaVersionInfo } from '@/lib/types';
import { languageName } from './logic';

export const versionLabel = (version: MediaVersionInfo) =>
  [version.label, version.width && version.height ? `${version.width}×${version.height}` : null, version.file?.container, version.file?.videoCodec]
    .filter(Boolean)
    .join(' · ');

export function TechnicalSheet({ version }: { version: MediaVersionInfo }) {
  const file = version.file;
  const rows: [string, string | null | undefined][] = [
    ['Versão', version.label],
    ['Resolução', version.width && version.height ? `${version.width}×${version.height}` : null],
    ['Container', file?.container],
    ['Vídeo', [file?.videoCodec, file?.hdrFormat].filter(Boolean).join(' · ')],
    [
      'Áudio',
      file?.audioTracks
        .map((track) => [languageName(track.language), track.codec, track.channels ? plural(track.channels, 'canal', 'canais') : null].filter(Boolean).join(' '))
        .join('; '),
    ],
    [
      'Legendas',
      file?.subtitleTracks
        .map((track) => `${languageName(track.language)} (${track.format}${track.isForced ? ', forçada' : ''})`)
        .join('; '),
    ],
    ['Duração', version.durationSeconds ? formatClock(version.durationSeconds) : null],
    ['Bitrate', file?.bitrate ? `${(file.bitrate / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} Mb/s` : null],
    ['Tamanho', file ? formatBytes(file.sizeBytes) : null],
  ];
  return (
    <dl className="divide-y divide-line text-sm">
      {rows
        .filter(([, value]) => value)
        .map(([term, value]) => (
          <div key={term} className="grid grid-cols-[7rem_1fr] gap-3 py-2">
            <dt className="text-muted">{term}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
