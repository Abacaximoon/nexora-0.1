import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Card, Progress } from '@/components/ui/display';
import { Notice } from '@/components/ui/states';
import { useCan } from '@/features/auth/session';
import { invalidateCatalog } from '@/features/media/queries';
import { apiFetch } from '@/lib/api';
import {
  ENGINE_PROVIDERS,
  type EngineDashboard,
  type EngineJobRef,
  type EngineTestResult,
  type Job,
  type Paged,
} from '@/lib/types';
import { DASHBOARD_URL, engineErrorMessage, GATED, isRunning, jobSummary, providerName } from './shared';

export interface Outcome {
  tone: 'info' | 'warning' | 'danger';
  text: string;
}

function outcomeOf(status: string, result: unknown): Outcome {
  if (status === 'FAILED') return { tone: 'danger', text: 'A pesquisa falhou. Veja os detalhes em Processamento.' };
  if (status === 'CANCELLED') return { tone: 'warning', text: 'A pesquisa foi cancelada antes de terminar.' };
  const summary = jobSummary(result);
  return { tone: 'info', text: summary ? `Pesquisa concluída: ${summary}.` : 'A pesquisa terminou.' };
}

/** Segue o lote até o fim; o resumo vem do próprio lote ou da lista de tarefas. */
export function useEngineJob(dashboard: EngineDashboard, reload: () => Promise<EngineDashboard | undefined>) {
  const client = useQueryClient();
  const canSeeJobs = useCan()('admin.access');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const watched = useRef<string | null>(null);
  const job = dashboard.activeJob;
  const running = isRunning(job);

  const finish = useCallback(
    async (jobId: string) => {
      void invalidateCatalog(client);
      let found: Job | undefined;
      if (canSeeJobs) {
        try {
          const { items } = await apiFetch<Paged<Job>>('/api/admin/jobs?type=METADATA&limit=100');
          found = items.find((entry) => entry.id === jobId);
        } catch {
          // Sem o detalhe, o texto neutro abaixo basta.
        }
      }
      setOutcome(
        found && found.status !== 'QUEUED' && found.status !== 'RUNNING'
          ? outcomeOf(found.status, found.result)
          : { tone: 'info', text: 'A pesquisa não está mais em andamento. Confira o resultado em Processamento.' },
      );
    },
    [client, canSeeJobs],
  );

  useEffect(() => {
    if (job && running) {
      watched.current = job.id;
    } else if (job) {
      watched.current = null;
      setOutcome(outcomeOf(job.status, job.result));
      void invalidateCatalog(client);
    } else if (watched.current) {
      const id = watched.current;
      watched.current = null;
      void finish(id);
    }
  }, [client, finish, job, running]);

  async function start(refresh: boolean) {
    setOutcome(null);
    const { jobId } = await apiFetch<EngineJobRef>(`${DASHBOARD_URL}/reprocess`, { method: 'POST', body: { refresh } });
    watched.current = jobId;
    const data = await reload();
    // Um lote curto pode terminar antes de aparecer em `activeJob`.
    if (data && !data.activeJob && watched.current === jobId) {
      watched.current = null;
      await finish(jobId);
    }
  }

  return { outcome, running, start };
}

const CONFIRM = {
  identify: {
    title: 'Identificar o acervo novamente?',
    description: 'Procura obras ainda sem vínculo nos provedores ativos. Vínculos e edições manuais são mantidos.',
    confirm: 'Identificar',
  },
  refresh: {
    title: 'Atualizar as obras vinculadas?',
    description: 'Consulta de novo os provedores das obras já vinculadas. Pode levar alguns minutos.',
    confirm: 'Atualizar',
  },
};

export function ActionsCard({
  consent,
  job,
  running,
  outcome,
  onStart,
  onTested,
}: {
  consent: boolean;
  job: EngineDashboard['activeJob'];
  running: boolean;
  outcome: Outcome | null;
  onStart: (refresh: boolean) => Promise<void>;
  onTested: () => void;
}) {
  const [pending, setPending] = useState<'test' | 'identify' | 'refresh' | null>(null);
  const [confirm, setConfirm] = useState<'identify' | 'refresh' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [test, setTest] = useState<EngineTestResult | null>(null);
  const gate = useId();

  async function run(action: 'test' | 'identify' | 'refresh', task: () => Promise<void>) {
    setPending(action);
    setError(null);
    try {
      await task();
    } catch (cause) {
      setError(engineErrorMessage(cause));
    } finally {
      setPending(null);
    }
  }

  const blocked = !consent || pending !== null;
  const describedBy = consent ? undefined : gate;

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Ações</h2>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={blocked}
          loading={pending === 'test'}
          aria-describedby={describedBy}
          onClick={() =>
            void run('test', async () => {
              setTest(null);
              setTest(await apiFetch<EngineTestResult>(`${DASHBOARD_URL}/test`, { method: 'POST' }));
              onTested();
            })
          }
        >
          Testar conexão
        </Button>
        <Button
          disabled={blocked || running}
          loading={pending === 'identify'}
          aria-describedby={describedBy}
          onClick={() => setConfirm('identify')}
        >
          Identificar acervo novamente
        </Button>
        <Button
          disabled={blocked || running}
          loading={pending === 'refresh'}
          aria-describedby={describedBy}
          onClick={() => setConfirm('refresh')}
        >
          Atualizar vinculados
        </Button>
      </div>
      {!consent && (
        <p id={gate} className="text-sm text-muted">
          {GATED}.
        </p>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {test && (
          <div>
            <p className={test.ok ? 'text-sm text-success' : 'text-sm text-warning'}>{test.message}</p>
            <ul aria-label="Resultado do teste" className="mt-1 text-sm">
              {ENGINE_PROVIDERS.filter((id) => test.providers?.[id] !== undefined).map((id) => (
                <li key={id}>
                  {providerName(id)}: {test.providers?.[id] ? 'disponível' : 'indisponível'}
                </li>
              ))}
            </ul>
          </div>
        )}
        {outcome && <Notice tone={outcome.tone}>{outcome.text}</Notice>}
      </div>
      {job && running && (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm">Pesquisando no acervo… {Math.round(job.progress)}%</p>
          <Progress value={job.progress} label="Progresso das pesquisas" />
          <p className="text-xs text-muted">Você pode sair desta página.</p>
        </div>
      )}
      {confirm && (
        <Dialog
          open
          onOpenChange={(open) => !open && setConfirm(null)}
          title={CONFIRM[confirm].title}
          description={CONFIRM[confirm].description}
          footer={
            <>
              <Button onClick={() => setConfirm(null)}>Cancelar</Button>
              <Button
                variant="primary"
                onClick={() => {
                  const action = confirm;
                  setConfirm(null);
                  void run(action, () => onStart(action === 'refresh'));
                }}
              >
                {CONFIRM[confirm].confirm}
              </Button>
            </>
          }
        />
      )}
    </Card>
  );
}
