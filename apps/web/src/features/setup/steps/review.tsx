import { Button } from '@/components/ui/button';
import { libraryTypeLabel } from '@/features/libraries/meta';
import { ACCENTS, STEPS, type StepId } from '../model';
import type { StepProps } from './types';

export function ReviewStep({ data, status, onEdit }: StepProps & { onEdit: (index: number) => void }) {
  const transcoding = (status.hardware?.ffmpeg ?? false) && data.transcode.enabled;
  const onOff = (value: boolean) => (value ? 'ligada' : 'desligada');
  const sections: { step: StepId; lines: string[] }[] = [
    { step: 'language', lines: [data.language === 'pt-BR' ? 'Português (Brasil)' : 'English (United States)'] },
    { step: 'server', lines: [data.serverName] },
    { step: 'admin', lines: [`${data.admin.name} · ${data.admin.email}`, 'Senha definida'] },
    {
      step: 'directories',
      lines: data.storage.length ? data.storage.map((location) => `${location.name}: ${location.path}`) : ['Nenhum local'],
    },
    {
      step: 'libraries',
      lines: data.libraries.length
        ? data.libraries.map((library) => `${library.name} (${libraryTypeLabel(library.type)})`)
        : ['Nenhuma biblioteca'],
    },
    {
      step: 'organization',
      lines: [
        `Organização automática ${onOff(data.defaults.autoOrganize)}`,
        `Monitoramento: ${data.defaults.watchEnabled ? 'ligado' : 'desligado'}`,
      ],
    },
    {
      step: 'transcode',
      lines: [
        transcoding
          ? `Habilitada · aceleração ${data.transcode.hardwareAcceleration === 'auto' ? 'automática' : 'nenhuma'} · até ${data.transcode.maxConcurrent} sessão(ões)`
          : 'Desabilitada',
      ],
    },
    { step: 'appearance', lines: [ACCENTS.find((accent) => accent.value === data.accentColor)?.label ?? data.accentColor] },
  ];

  return (
    <dl className="divide-y divide-line rounded-md border border-line">
      {sections.map(({ step, lines }) => {
        const index = STEPS.findIndex((item) => item.id === step);
        const label = STEPS[index]!.label;
        return (
          <div key={step} className="flex items-start justify-between gap-3 p-3">
            <div className="min-w-0">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="text-sm break-words">
                {lines.map((line, lineIndex) => (
                  <p key={lineIndex}>{line}</p>
                ))}
              </dd>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onEdit(index)} aria-label={`Editar ${label}`}>
              Editar
            </Button>
          </div>
        );
      })}
    </dl>
  );
}
