import { Button } from '@/components/ui/button';
import { libraryTypeLabel } from '@/features/libraries/meta';
import { UI_VARIANT_INFO } from '@/features/ui/VariantPicker';
import { ACCENTS, STEPS, type SetupData, type StepId } from '../model';
import type { StepProps } from './types';

function summary(step: StepId, data: SetupData, ffmpeg: boolean): string[] {
  const onOff = (value: boolean) => (value ? 'ligada' : 'desligada');
  const language = data.language === 'pt-BR' ? 'Português (Brasil)' : 'English (United States)';
  const admin = [`${data.admin.name} · ${data.admin.email}`, data.admin.password ? 'Senha definida' : 'Senha pendente'];
  switch (step) {
    case 'account':
      return [data.serverName, ...admin];
    case 'language':
      return [language];
    case 'server':
      return [data.serverName];
    case 'admin':
      return admin;
    case 'directories':
      return data.storage.length ? data.storage.map((location) => `${location.name}: ${location.path}`) : ['Nenhum local'];
    case 'libraries':
      return data.libraries.length
        ? data.libraries.map((library) => `${library.name} (${libraryTypeLabel(library.type)})`)
        : ['Nenhuma biblioteca'];
    case 'organization':
      return [
        `Organização automática ${onOff(data.defaults.autoOrganize)}`,
        `Monitoramento: ${data.defaults.watchEnabled ? 'ligado' : 'desligado'}`,
      ];
    case 'metadata':
      return [
        `Identificação automática: ${data.metadataConsent === true ? 'Permitida' : data.metadataConsent === false ? 'Sem compartilhamento' : 'Não escolhida'}`,
      ];
    case 'hardware':
      return [`Aceleração ${data.transcode.hardwareAcceleration === 'auto' ? 'automática' : 'desativada'}`];
    case 'transcode':
      return [
        ffmpeg && data.transcode.enabled ? `Habilitada, até ${data.transcode.maxConcurrent} sessão(ões)` : 'Desabilitada',
      ];
    case 'appearance':
      return [
        `Interface ${UI_VARIANT_INFO[data.uiVariant].label}`,
        ACCENTS.find((accent) => accent.value === data.accentColor)?.label ?? data.accentColor,
      ];
    case 'review':
      return [];
  }
}

export function ReviewStep({ data, status, steps, onEdit }: StepProps & { steps: readonly StepId[]; onEdit: (step: StepId) => void }) {
  const ffmpeg = status.hardware?.ffmpeg ?? false;
  return (
    <dl className="panel divide-y divide-line">
      {steps
        .filter((step) => step !== 'review')
        .map((step) => (
          <div key={step} className="flex items-start justify-between gap-3 p-3">
            <div className="min-w-0">
              <dt className="text-xs text-muted">{STEPS[step].label}</dt>
              <dd className="text-sm break-words">
                {summary(step, data, ffmpeg).map((line, index) => (
                  <p key={index}>{line}</p>
                ))}
              </dd>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onEdit(step)} aria-label={`Editar ${STEPS[step].label}`}>
              Editar
            </Button>
          </div>
        ))}
    </dl>
  );
}
