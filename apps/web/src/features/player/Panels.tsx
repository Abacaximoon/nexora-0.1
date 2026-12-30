import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { languageName } from '@/features/media/logic';
import { formatBytes, formatClock, plural } from '@/lib/format';
import type { MediaVersionInfo, PlaybackInfo, PlaybackSubtitle } from '@/lib/types';
import type { PlayerPrefs } from './prefs';
import { availableShortcuts, type ShortcutSupport } from './shortcuts';

export type PanelName = 'captions' | 'settings' | 'info' | 'help' | 'more';

export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** Painel dentro do player (portais ficariam invisíveis em tela cheia). */
export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  // Quem devolve o foco é o player: o botão que abriu pode estar em outro painel.
  useEffect(() => closeRef.current?.focus(), []);
  return (
    <div
      role="dialog"
      aria-labelledby={titleId}
      // Em telas estreitas vira uma folha inferior (a barra de controles fica oculta enquanto isso).
      className="absolute inset-x-0 top-16 bottom-0 z-30 flex flex-col justify-end sm:right-4 sm:bottom-28 sm:left-auto sm:w-80"
    >
      <div className="ui-player-panel flex max-h-full flex-col rounded-t-xl border border-line-strong bg-bg-soft pb-[env(safe-area-inset-bottom)] shadow-overlay sm:rounded-lg sm:pb-0">
        <div className="flex items-center justify-between gap-2 border-b border-line py-1 pr-1 pl-4">
          <h2 id={titleId} className="text-sm font-semibold">
            {title}
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar painel" className="flex size-11 items-center justify-center rounded-md hover:bg-surface-2">
            <X aria-hidden className="size-4" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto p-3">{children}</div>
      </div>
    </div>
  );
}

function Choices<T extends string | number>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: T;
  options: { value: T; label: string; disabled?: string }[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="mb-3 last:mb-0">
      <legend className="mb-1 text-xs text-muted">{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="flex min-h-10 items-center gap-3 rounded-sm px-2 text-sm has-disabled:opacity-60 has-enabled:cursor-pointer has-enabled:hover:bg-surface-2">
          <input type="radio" name={name} checked={value === option.value} disabled={Boolean(option.disabled)} onChange={() => onChange(option.value)} />
          <span>
            {option.label}
            {option.disabled && <span className="block text-xs text-muted">{option.disabled}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export const subtitleLabel = (track: PlaybackSubtitle) =>
  [track.title || languageName(track.language), track.isForced ? '(forçada)' : null].filter(Boolean).join(' ');

export function CaptionsPanel({
  tracks,
  active,
  onSelect,
  prefs,
  onPrefs,
}: {
  tracks: PlaybackSubtitle[];
  active: string | null;
  onSelect: (id: string | null) => void;
  prefs: PlayerPrefs;
  onPrefs: (patch: Partial<PlayerPrefs>) => void;
}) {
  return (
    <>
      <Choices
        legend={tracks.length ? 'Faixa' : 'Este arquivo não tem legendas.'}
        value={active ?? ''}
        onChange={(id) => onSelect(id || null)}
        options={[
          { value: '', label: 'Desligadas' },
          ...tracks.map((track) => ({
            value: track.id,
            label: `${subtitleLabel(track)} · ${track.format}`,
            // A API não distingue legenda incorporada de formato não convertido.
            disabled: track.url ? undefined : 'Incorporada ou em formato sem suporte',
          })),
        ]}
      />
      <Choices
        legend="Tamanho"
        value={prefs.cueSize}
        onChange={(cueSize) => onPrefs({ cueSize })}
        options={[
          { value: 'sm', label: 'Pequeno' },
          { value: 'md', label: 'Médio' },
          { value: 'lg', label: 'Grande' },
        ]}
      />
      <Choices
        legend="Cor"
        value={prefs.cueColor}
        onChange={(cueColor) => onPrefs({ cueColor })}
        options={[
          { value: 'white', label: 'Branca' },
          { value: 'yellow', label: 'Amarela' },
        ]}
      />
      <Choices
        legend="Fundo"
        value={prefs.cueBackground}
        onChange={(cueBackground) => onPrefs({ cueBackground })}
        options={[
          { value: 'dark', label: 'Escuro' },
          { value: 'none', label: 'Sem fundo' },
        ]}
      />
    </>
  );
}

export function SettingsPanel({
  rate,
  onRate,
  playback,
  isEpisode,
  prefs,
  onPrefs,
}: {
  rate: number;
  onRate: (rate: number) => void;
  playback: PlaybackInfo;
  isEpisode: boolean;
  prefs: PlayerPrefs;
  onPrefs: (patch: Partial<PlayerPrefs>) => void;
}) {
  const tracks = playback.audioTracks;
  return (
    <>
      <Choices legend="Velocidade" value={rate} onChange={onRate} options={RATES.map((value) => ({ value, label: `${value.toLocaleString('pt-BR')}×` }))} />
      <div className="mb-3">
        <p className="mb-1 text-xs text-muted">Áudio</p>
        {tracks.length === 0 && <p className="px-2 text-sm">Nenhuma faixa informada.</p>}
        <ul>
          {tracks.map((track) => (
            <li key={track.id} aria-disabled={tracks.length > 1} className="px-2 py-1 text-sm">
              {[track.title || languageName(track.language), track.codec, track.channels ? plural(track.channels, 'canal', 'canais') : null, track.isDefault ? 'padrão' : null]
                .filter(Boolean)
                .join(' · ')}
            </li>
          ))}
        </ul>
        {tracks.length > 1 && (
          <p className="px-2 text-xs text-muted">Trocar a faixa exige transcodificação (HLS), ainda não disponível.</p>
        )}
      </div>
      {isEpisode && (
        <label className="flex min-h-10 cursor-pointer items-center gap-3 px-2 text-sm">
          <input type="checkbox" checked={prefs.autoplayNext} onChange={(event) => onPrefs({ autoplayNext: event.target.checked })} />
          Reproduzir próximo episódio automaticamente
        </label>
      )}
    </>
  );
}

export function InfoPanel({ playback, version }: { playback: PlaybackInfo; version: MediaVersionInfo | undefined }) {
  const file = version?.file;
  const rows: [string, string | null | undefined][] = [
    ['Método', playback.method === 'HLS' ? 'HLS' : 'Reprodução direta'],
    ['Container', playback.container],
    ['Tipo', playback.mimeType],
    ['Codec de vídeo', file?.videoCodec],
    ['HDR', file?.hdrFormat],
    ['Resolução', version?.width && version.height ? `${version.width}×${version.height}` : null],
    ['Duração', playback.durationSeconds ? formatClock(playback.durationSeconds) : null],
    ['Tamanho', file ? formatBytes(file.sizeBytes) : null],
    ['Áudio', playback.audioTracks.map((track) => `${languageName(track.language)} (${track.codec})`).join('; ')],
    ['Legendas', playback.subtitleTracks.map((track) => `${languageName(track.language)} (${track.format})`).join('; ')],
    ['ID do arquivo', playback.fileId],
  ];
  return (
    <dl className="text-sm">
      {rows
        .filter(([, value]) => value)
        .map(([term, value]) => (
          <div key={term} className="py-1">
            <dt className="text-xs text-muted">{term}</dt>
            <dd className="break-all">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function HelpPanel(support: ShortcutSupport) {
  return (
    <dl className="text-sm">
      {availableShortcuts(support).map(([keys, description]) => (
        <div key={keys} className="flex justify-between gap-3 py-1.5">
          <dt className="shrink-0 font-medium">{keys}</dt>
          <dd className="text-right text-muted">{description}</dd>
        </div>
      ))}
    </dl>
  );
}
