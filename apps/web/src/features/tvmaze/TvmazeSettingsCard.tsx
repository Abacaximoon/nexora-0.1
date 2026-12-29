import { RefreshCw } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Card, Progress } from '@/components/ui/display';
import { Checkbox, Switch } from '@/components/ui/form';
import { SectionTitle } from '@/components/ui/headers';
import type { TvmazeSettings } from '@/lib/types';
import { TvmazeAttribution } from './TvmazeAttribution';

export interface TvmazeSettingsCardProps {
  consent: boolean;
  autoEnrich: boolean;
  busy: boolean;
  job: { status: 'QUEUED' | 'RUNNING'; progress: number } | null;
  counts?: TvmazeSettings['counts'];
  onConsent: (consent: boolean) => void;
  onAutoEnrich: (autoEnrich: boolean) => void;
  onTest: () => void;
  onFetchLibrary: () => void;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const summary = (counts: TvmazeSettings['counts']) =>
  [
    plural(counts.total, 'série', 'séries'),
    plural(counts.matched, 'vinculada', 'vinculadas'),
    `${counts.ambiguous} com mais de um resultado`,
    plural(counts.notFound, 'não encontrada', 'não encontradas'),
    plural(counts.unlinked, 'desvinculada', 'desvinculadas'),
    `${counts.pending} na fila`,
  ].join(' · ');

export function TvmazeSettingsCard(props: TvmazeSettingsCardProps) {
  const { consent, autoEnrich, busy, job, counts, onConsent, onAutoEnrich, onTest, onFetchLibrary } = props;
  const [confirming, setConfirming] = useState(false);
  const hint = useId();

  return (
    <section aria-label="TVmaze">
      <SectionTitle>Séries pelo TVmaze</SectionTitle>
      <Card className="flex flex-col items-start gap-3">
        <p className="text-sm">Capas, sinopses, episódios e elenco para séries. Não precisa de cadastro nem de chave.</p>
        <p className="text-sm text-muted">
          Para buscar informações, o Nexora envia ao TVmaze somente o título das séries, que pode ter sido obtido do nome do
          arquivo, e identificadores. Caminhos, nomes de usuários e os vídeos não são enviados.
        </p>
        <Checkbox label="Autorizo o envio de dados ao TVmaze" checked={consent} disabled={busy} onChange={onConsent} />
        <Switch
          label="Buscar séries novas automaticamente"
          description={consent ? 'Ligada ao autorizar. Capas e informações chegam sem você pedir.' : 'Ligada junto com a autorização.'}
          checked={autoEnrich}
          disabled={busy || !consent}
          onChange={onAutoEnrich}
        />
        {counts && <p className="text-sm">{summary(counts)}</p>}
        {job && (
          <div role="status" className="w-full">
            <p className="mb-1.5 text-sm">{job.status === 'QUEUED' ? 'Busca na fila' : `Buscando dados: ${job.progress}%`}</p>
            <Progress value={job.progress} label="Busca no TVmaze" />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            aria-describedby={consent ? undefined : hint}
            disabled={busy || !consent || job !== null}
            icon={<RefreshCw aria-hidden className="size-4" />}
            onClick={() => setConfirming(true)}
          >
            Buscar séries do acervo
          </Button>
          <Button disabled={busy || !consent} onClick={onTest}>
            Testar conexão com o TVmaze
          </Button>
        </div>
        {!consent && (
          <p id={hint} className="text-xs text-muted">
            Autorize o envio para buscar.
          </p>
        )}
        <TvmazeAttribution />
      </Card>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Buscar dados das séries?"
        description="Os títulos das séries de todas as bibliotecas, inclusive Não classificados, serão enviados ao TVmaze."
        confirmLabel="Enviar e buscar"
        onConfirm={() => {
          setConfirming(false);
          onFetchLibrary();
        }}
      />
    </section>
  );
}
