import { Check } from 'lucide-react';
import { Badge } from '@/components/ui/display';
import { Field, Input, Switch } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ACCENTS, MAX_TRANSCODE_SESSIONS } from '../model';
import type { StepProps } from './types';

export function MetadataStep() {
  return (
    <Notice>
      Provedores externos de metadados são opcionais e podem ser configurados depois. O Nexora funciona offline, sem
      nenhuma chave de API.
    </Notice>
  );
}

export function HardwareStep({ status }: StepProps) {
  const hardware = status.hardware;
  if (!hardware) return <Notice tone="warning">O servidor não informou o hardware detectado.</Notice>;
  const tools = [
    { name: 'FFmpeg', available: hardware.ffmpeg },
    { name: 'FFprobe', available: hardware.ffprobe },
  ];
  return (
    <dl className="divide-y divide-line rounded-md border border-line">
      {[
        { term: 'Processador', value: `${hardware.cpuCores} núcleos` },
        { term: 'Memória', value: `${formatBytes(hardware.memoryTotalBytes)} (${formatBytes(hardware.memoryFreeBytes)} livres)` },
      ].map(({ term, value }) => (
        <div key={term} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
          <dt className="text-muted">{term}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
      {tools.map((tool) => (
        <div key={tool.name} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <dt className="text-muted">{tool.name}</dt>
          <dd>
            <Badge tone={tool.available ? 'success' : 'danger'}>{tool.available ? 'Disponível' : 'Indisponível'}</Badge>
          </dd>
        </div>
      ))}
      <div className="flex flex-wrap justify-between gap-2 p-3 text-sm">
        <dt className="text-muted">Aceleração por GPU</dt>
        <dd className="max-w-md">
          <Badge tone={hardware.gpu.available ? 'info' : 'warning'}>{hardware.gpu.available ? 'Detectada' : 'Indisponível'}</Badge>
          {hardware.gpu.reason && <p className="mt-1 text-xs text-muted">{hardware.gpu.reason}</p>}
        </dd>
      </div>
    </dl>
  );
}

export function TranscodeStep({ data, update, errors, status }: StepProps) {
  const ffmpeg = status.hardware?.ffmpeg ?? false;
  const enabled = ffmpeg && data.transcode.enabled;
  const set = (patch: Partial<typeof data.transcode>) => update({ transcode: { ...data.transcode, ...patch } });
  return (
    <>
      {!ffmpeg && <Notice tone="warning">Transcodificação indisponível: o servidor não encontrou o FFmpeg.</Notice>}
      <Switch
        label="Habilitar transcodificação"
        description="Converte vídeos que o aparelho não consegue reproduzir diretamente."
        checked={enabled}
        disabled={!ffmpeg}
        onChange={(value) => set({ enabled: value })}
      />
      <Field label="Aceleração" hint="Aceleração por hardware só será usada após um teste efetivo no servidor. Sem isso, usa o processador.">
        {(control) => (
          <Select
            {...control}
            disabled={!enabled}
            value={data.transcode.hardwareAcceleration}
            onChange={(value) => set({ hardwareAcceleration: value === 'none' ? 'none' : 'auto' })}
            options={[
              { value: 'auto', label: 'Automática' },
              { value: 'none', label: 'Nenhuma (somente processador)' },
            ]}
          />
        )}
      </Field>
      <Field label="Sessões simultâneas" error={errors.maxConcurrent}>
        {(control) => (
          <Input
            {...control}
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_TRANSCODE_SESSIONS}
            disabled={!enabled}
            value={data.transcode.maxConcurrent}
            onChange={(event) => set({ maxConcurrent: event.target.value })}
          />
        )}
      </Field>
    </>
  );
}

export function AppearanceStep({ data, update }: StepProps) {
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Cor de destaque</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ACCENTS.map((accent) => (
            <label
              key={accent.value}
              className={cn(
                'flex min-h-12 cursor-pointer items-center gap-2.5 rounded-md border px-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-[#a9c4ff]',
                data.accentColor === accent.value ? 'border-fg' : 'border-line-strong',
              )}
            >
              <input
                type="radio"
                name="accent"
                className="sr-only"
                checked={data.accentColor === accent.value}
                onChange={() => update({ accentColor: accent.value })}
              />
              <span aria-hidden className="size-5 shrink-0 rounded-sm" style={{ background: accent.value }} />
              <span className="flex-1">{accent.label}</span>
              {data.accentColor === accent.value && <Check aria-hidden className="size-4" />}
            </label>
          ))}
        </div>
      </fieldset>
      <div aria-hidden className="panel flex gap-4 p-4">
        <div className="flex w-28 flex-col gap-2">
          <span className="rounded-sm border-l-2 bg-surface-2 px-2 py-1 text-xs" style={{ borderColor: data.accentColor }}>
            Início
          </span>
          <span className="px-2 text-xs text-muted">Bibliotecas</span>
        </div>
        <div className="flex-1">
          <p className="font-display font-bold">Prévia</p>
          <div className="mt-2 h-1.5 rounded-full bg-surface-2">
            <div className="h-full w-2/3 rounded-full" style={{ background: data.accentColor }} />
          </div>
        </div>
      </div>
    </>
  );
}
