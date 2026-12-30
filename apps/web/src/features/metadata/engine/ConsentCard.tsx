import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Card } from '@/components/ui/display';
import { ENGINE_PROVIDER_INFO, ENGINE_PROVIDERS, type EngineSettings, type EngineSettingsUpdate } from '@/lib/types';
import { PRIVACY } from './shared';

export function ConsentCard({
  settings,
  busy,
  onSave,
}: {
  settings: EngineSettings;
  busy: boolean;
  onSave: (update: EngineSettingsUpdate, done: string) => void;
}) {
  const [revoking, setRevoking] = useState(false);
  const state = !settings.consent ? 'Sem compartilhamento' : settings.autoIdentify ? 'Permitida' : 'Autorizada, mas desligada';
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">
        Identificação automática: <span className={settings.consent ? 'text-success' : 'text-warning'}>{state}</span>
      </h2>
      <p className="text-sm text-muted">
        {settings.consent
          ? 'O servidor consulta os provedores abaixo para reconhecer suas obras e completar capas e textos.'
          : 'Nada é enviado para fora. Permita para reconhecer filmes, séries e animes sem precisar de chave ou cadastro.'}
      </p>
      <div>
        {settings.consent ? (
          <Button disabled={busy} onClick={() => setRevoking(true)}>
            Revogar autorização
          </Button>
        ) : (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => onSave({ consent: true, autoIdentify: true }, 'Identificação automática permitida.')}
          >
            Permitir identificação automática
          </Button>
        )}
      </div>
      <details className="text-sm">
        <summary className="min-h-11 cursor-pointer py-3 font-medium">Quem recebe as consultas</summary>
        <ul className="flex flex-col gap-2 pb-2">
          {ENGINE_PROVIDERS.map((id) => (
            <li key={id}>
              <a href={ENGINE_PROVIDER_INFO[id].url} target="_blank" rel="noreferrer noopener" className="font-semibold underline">
                {ENGINE_PROVIDER_INFO[id].name}
              </a>
              <span className="block text-muted">Recebe: {ENGINE_PROVIDER_INFO[id].sends}.</span>
            </li>
          ))}
        </ul>
      </details>
      <p className="text-sm text-muted">{PRIVACY}</p>
      <ConfirmDialog
        open={revoking}
        onOpenChange={setRevoking}
        title="Revogar a autorização?"
        description="As consultas aos provedores externos param. Os dados, capas e textos já salvos continuam no seu acervo."
        confirmLabel="Revogar"
        onConfirm={() => {
          setRevoking(false);
          onSave({ consent: false }, 'Autorização revogada.');
        }}
      />
    </Card>
  );
}
