import { ScanSearch, ShieldCheck, type LucideIcon } from 'lucide-react';
import { useId } from 'react';
import { Badge } from '@/components/ui/display';
import { Field, FieldError, Input, Switch } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { formatBytes } from '@/lib/format';
import { ENGINE_PROVIDER_INFO, ENGINE_PROVIDERS } from '@/lib/types';
import { MAX_TRANSCODE_SESSIONS } from '../model';
import type { StepProps } from './types';

const CONSENT_OPTIONS: { value: boolean; icon: LucideIcon; tile: string; title: string; description: string }[] = [
  {
    value: true,
    icon: ScanSearch,
    tile: 'brand-gradient text-white',
    title: 'Permitir identificação automática',
    description: 'O Nexora consulta os serviços abaixo para completar sua biblioteca.',
  },
  {
    value: false,
    icon: ShieldCheck,
    tile: 'border border-line-strong text-fg',
    title: 'Continuar sem compartilhar',
    description: 'Nenhuma consulta a esses serviços. As mídias são identificadas pelos nomes dos arquivos.',
  },
];

export function MetadataStep({ data, update, errors }: StepProps) {
  const id = useId();
  const error = errors.metadataConsent;
  const errorId = `${id}-erro`;
  return (
    <>
      <fieldset className="flex min-w-0 flex-col gap-3" aria-describedby={`${id}-texto${error ? ` ${errorId}` : ''}`}>
        <legend className="mb-2 text-lg font-bold">Identificação automática de mídias</legend>
        <div id={`${id}-texto`} className="flex flex-col gap-2 text-sm">
          <p>
            Permita que o Nexora consulte serviços externos para encontrar capas, sinopses, informações e imagens dos
            episódios da sua biblioteca.
          </p>
          <p className="text-muted">
            Apenas as informações necessárias para a pesquisa serão compartilhadas, como título, ano, temporada e número do
            episódio. Seus arquivos de vídeo permanecerão no seu servidor.
          </p>
        </div>
        {CONSENT_OPTIONS.map(({ value, icon: Icon, tile, title, description }) => {
          const key = `${id}-${value}`;
          return (
            <label
              key={key}
              className="flex cursor-pointer items-start gap-3 rounded-md border border-line-strong bg-surface p-4 hover:bg-surface-2 has-checked:border-brand has-checked:bg-brand/12 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
            >
              <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-md ${tile}`}>
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span id={`${key}-titulo`} className="block font-semibold">
                  {title}
                </span>
                <span id={`${key}-descricao`} className="block text-sm text-muted">
                  {description}
                </span>
              </span>
              <input
                type="radio"
                name={`${id}-consentimento`}
                checked={data.metadataConsent === value}
                onChange={() => update({ metadataConsent: value })}
                aria-labelledby={`${key}-titulo`}
                aria-describedby={`${key}-descricao`}
                aria-invalid={Boolean(error)}
                className="mt-1 size-5 shrink-0 accent-brand"
              />
            </label>
          );
        })}
        <FieldError id={errorId} message={error} />
      </fieldset>

      <section aria-labelledby={`${id}-provedores`} className="flex min-w-0 flex-col gap-2">
        <h2 id={`${id}-provedores`} className="text-base font-bold">
          Quem poderá receber as consultas
        </h2>
        <ul className="divide-y divide-line rounded-md border border-line">
          {ENGINE_PROVIDERS.map((provider) => (
            <li key={provider} className="p-3 text-sm break-words">
              <span className="block font-medium">{ENGINE_PROVIDER_INFO[provider].name}</span>
              <span className="block text-muted">Recebe {ENGINE_PROVIDER_INFO[provider].sends}.</span>
            </li>
          ))}
        </ul>
        <p className="text-sm">
          Nunca são enviados arquivos de vídeo, trechos deles, caminhos completos de pastas, credenciais, informações
          pessoais ou dados internos do servidor.
        </p>
        <p className="text-xs text-muted">
          Como em qualquer acesso à internet, o serviço consultado vê o endereço IP de saída do servidor.
        </p>
        <p className="text-xs text-muted">
          TVmaze e TMDB são opcionais, têm autorização própria e continuam desligados até você ativá-los em Administração →
          Metadados e provedores.
        </p>
        <p className="text-xs text-muted">Você pode mudar esta escolha depois em Administração → Metadados e provedores.</p>
      </section>
    </>
  );
}

export function HardwareStep({ data, update, status }: StepProps) {
  const hardware = status.hardware;
  if (!hardware) return <Notice tone="warning">O servidor não informou o hardware detectado.</Notice>;
  const tools = [
    { name: 'FFmpeg', available: hardware.ffmpeg },
    { name: 'FFprobe', available: hardware.ffprobe },
  ];
  return (
    <>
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
      <Field label="Aceleração" hint="Aceleração por hardware usa a GPU para converter vídeo. Só será usada após um teste efetivo no servidor; sem isso, usa o processador.">
        {(control) => (
          <Select
            {...control}
            value={data.transcode.hardwareAcceleration}
            onChange={(value) => update({ transcode: { ...data.transcode, hardwareAcceleration: value === 'none' ? 'none' : 'auto' } })}
            options={[
              { value: 'auto', label: 'Automática' },
              { value: 'none', label: 'Nenhuma (somente processador)' },
            ]}
          />
        )}
      </Field>
    </>
  );
}

export function TranscodeStep({ data, update, errors, status, touch }: StepProps) {
  const ffmpeg = status.hardware?.ffmpeg ?? false;
  const enabled = ffmpeg && data.transcode.enabled;
  const set = (patch: Partial<typeof data.transcode>) => update({ transcode: { ...data.transcode, ...patch } });
  return (
    <>
      {!ffmpeg && <Notice tone="warning">Transcodificação indisponível: o servidor não encontrou o FFmpeg.</Notice>}
      <Switch
        label="Habilitar transcodificação"
        description="Converter vídeos que o aparelho não reproduz. A conversão ainda não existe nesta versão: a escolha apenas fica salva."
        checked={enabled}
        disabled={!ffmpeg}
        onChange={(value) => set({ enabled: value })}
      />
      <Field label="Sessões simultâneas" hint="Quantos vídeos poderão ser convertidos ao mesmo tempo. Cada um consome processador ou GPU." error={errors.maxConcurrent}>
        {(control) => (
          <Input
            {...control}
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_TRANSCODE_SESSIONS}
            disabled={!enabled}
            onBlur={() => touch('maxConcurrent')}
            value={data.transcode.maxConcurrent}
            onChange={(event) => set({ maxConcurrent: event.target.value })}
          />
        )}
      </Field>
    </>
  );
}

