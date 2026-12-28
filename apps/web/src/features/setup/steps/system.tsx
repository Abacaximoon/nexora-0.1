import { Badge } from '@/components/ui/display';
import { Field, Input, Switch } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { formatBytes } from '@/lib/format';
import { MAX_TRANSCODE_SESSIONS } from '../model';
import type { StepProps } from './types';

export function MetadataStep() {
  return (
    <Notice>
      Provedores externos de metadados ainda não estão disponíveis nesta versão. O Nexora identifica as mídias pelos
      nomes dos arquivos, offline e sem chave de API, e você pode editar os dados depois. Não há nada a configurar aqui.
    </Notice>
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

