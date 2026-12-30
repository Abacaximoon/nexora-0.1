import type { ReactNode } from 'react';
import { Card } from '@/components/ui/display';
import { Switch } from '@/components/ui/form';
import { Select, type SelectOption } from '@/components/ui/select';
import type { EngineSettings, EngineSettingsUpdate } from '@/lib/types';
import { GATED } from './shared';

const LANGUAGES: SelectOption[] = [
  { value: 'pt-BR', label: 'Português do Brasil' },
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'it', label: 'Italiano' },
  { value: 'ja', label: '日本語' },
];

const withCurrent = (options: SelectOption[], value: string) =>
  options.some((option) => option.value === value) ? options : [...options, { value, label: value }];

type BooleanKey =
  | 'autoIdentify'
  | 'fetchEpisodeImages'
  | 'generateLocalThumbnails'
  | 'fetchPosters'
  | 'fetchBanners'
  | 'autoUpdate'
  | 'preserveManual'
  | 'persistentCache';

export function SettingsList({
  settings,
  busy,
  onSave,
}: {
  settings: EngineSettings;
  busy: boolean;
  onSave: (update: EngineSettingsUpdate, done: string) => void;
}) {
  const toggle = (key: BooleanKey, label: string, description: string, gated = false) => {
    const locked = gated && !settings.consent;
    return (
      <li className="py-1">
        <Switch
          label={label}
          description={locked ? `${description} ${GATED}.` : description}
          checked={!locked && settings[key]}
          disabled={locked || busy}
          onChange={(value) => onSave({ [key]: value }, `${label}: ${value ? 'ligado' : 'desligado'}.`)}
        />
      </li>
    );
  };

  const choice = (label: string, hint: string, value: string, options: SelectOption[], change: (value: string) => EngineSettingsUpdate) => (
    <li className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <SelectRow label={label} hint={hint}>
        <Select
          aria-label={label}
          className="sm:w-64!"
          value={value}
          disabled={busy}
          options={options}
          onChange={(next) => onSave(change(next), `${label} atualizado.`)}
        />
      </SelectRow>
    </li>
  );

  return (
    <Card>
      <h2 className="mb-1 text-lg font-semibold">Configurações</h2>
      <ul className="divide-y divide-line">
        {toggle('autoIdentify', 'Identificação automática', 'Reconhece obras novas assim que chegam ao acervo.', true)}
        {choice('Idioma principal', 'Usado em títulos e sinopses.', settings.language, withCurrent(LANGUAGES, settings.language), (language) => ({ language }))}
        {choice(
          'Idioma alternativo',
          'Quando não houver texto no principal.',
          settings.fallbackLanguage,
          withCurrent(LANGUAGES, settings.fallbackLanguage),
          (fallbackLanguage) => ({ fallbackLanguage }),
        )}
        {toggle('fetchEpisodeImages', 'Buscar imagens de episódios', 'Baixa a imagem de cada episódio.', true)}
        {toggle('generateLocalThumbnails', 'Gerar miniaturas locais', 'Cria imagens a partir do vídeo, sem consultar ninguém.')}
        {toggle('fetchPosters', 'Buscar pôsteres', 'Capas das obras.', true)}
        {toggle('fetchBanners', 'Buscar banners', 'Imagens de fundo das obras.', true)}
        {toggle('autoUpdate', 'Atualizar metadados automaticamente', 'Renova os dados de obras vinculadas.', true)}
        {toggle('preserveManual', 'Preservar alterações manuais', 'O que você editar não é sobrescrito.')}
        {toggle('persistentCache', 'Cache persistente', 'Guarda respostas para não repetir consultas.')}
        {choice(
          'Processamentos simultâneos',
          'Quantas obras são consultadas ao mesmo tempo.',
          String(settings.concurrency),
          [{ value: 'auto', label: 'Automático e limitado' }, ...['1', '2', '3', '4'].map((value) => ({ value, label: value }))],
          (value) => ({ concurrency: value === 'auto' ? 'auto' : Number(value) }),
        )}
        {choice(
          'Agrupar temporadas de animes',
          'Como tratar temporadas e partes.',
          settings.animeGrouping,
          [
            { value: 'group', label: 'Agrupar em uma série' },
            { value: 'separate', label: 'Separar em obras independentes' },
          ],
          (value) => ({ animeGrouping: value === 'separate' ? 'separate' : 'group' }),
        )}
      </ul>
    </Card>
  );
}

function SelectRow({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <>
      <div className="min-w-0 text-sm">
        <span className="block font-medium">{label}</span>
        <span className="block text-muted">{hint}</span>
      </div>
      <div className="w-full shrink-0 sm:w-64">{children}</div>
    </>
  );
}
