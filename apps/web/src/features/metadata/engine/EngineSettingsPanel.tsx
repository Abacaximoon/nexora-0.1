import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { SkeletonList } from '@/components/ui/display';
import { ErrorState, Notice } from '@/components/ui/states';
import { apiFetch } from '@/lib/api';
import type { EngineDashboard, EngineSettingsUpdate } from '@/lib/types';
import { ActionsCard, useEngineJob } from './ActionsCard';
import { ConsentCard } from './ConsentCard';
import { MonitorCards } from './MonitorCards';
import { ProvidersCard } from './ProvidersCard';
import { SettingsList } from './SettingsList';
import { DASHBOARD_URL, dashboardKey, engineErrorMessage, useEngineDashboard } from './shared';

export function EngineSettingsPanel() {
  const dashboard = useEngineDashboard();
  if (dashboard.isPending) return <SkeletonList rows={4} />;
  if (!dashboard.data) {
    return (
      <ErrorState
        title="Não foi possível carregar o motor de metadados"
        error={dashboard.error}
        onRetry={() => void dashboard.refetch()}
      />
    );
  }
  return <Panel data={dashboard.data} reload={async () => (await dashboard.refetch()).data} />;
}

function Panel({ data, reload }: { data: EngineDashboard; reload: () => Promise<EngineDashboard | undefined> }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState<string | null>(null);
  const job = useEngineJob(data, reload);

  async function save(update: EngineSettingsUpdate, done: string) {
    setBusy(true);
    setSaved('');
    setError(null);
    try {
      // Uma consulta antiga em andamento não pode desfazer o que acabou de ser salvo.
      await client.cancelQueries({ queryKey: dashboardKey });
      client.setQueryData(dashboardKey, await apiFetch<EngineDashboard>(DASHBOARD_URL, { method: 'PATCH', body: update }));
      setSaved(done);
    } catch (cause) {
      setError(engineErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  const onSave = (update: EngineSettingsUpdate, done: string) => void save(update, done);

  return (
    <div className="flex flex-col gap-4">
      <ConsentCard settings={data.settings} busy={busy} onSave={onSave} />
      {/* Fixo no rodapé da janela: o retorno aparece mesmo com o controle longe do topo. */}
      <div className="pointer-events-none sticky bottom-24 z-10 empty:hidden md:bottom-4">
        <p role="status" className={saved ? 'panel pointer-events-auto bg-surface-2! px-4 py-2 text-sm' : 'sr-only'}>
          {saved}
        </p>
        {error && (
          <div className="pointer-events-auto rounded-md bg-bg">
            <Notice tone="danger">{error}</Notice>
          </div>
        )}
      </div>
      <SettingsList settings={data.settings} busy={busy} onSave={onSave} />
      <ProvidersCard settings={data.settings} busy={busy} onSave={onSave} />
      <ActionsCard
        consent={data.settings.consent}
        job={data.activeJob}
        running={job.running}
        outcome={job.outcome}
        onStart={job.start}
        onTested={() => void reload()}
      />
      <MonitorCards data={data} lastOutcome={job.outcome?.text ?? null} />
    </div>
  );
}
