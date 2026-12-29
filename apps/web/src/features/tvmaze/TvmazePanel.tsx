import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SkeletonList } from '@/components/ui/display';
import { ErrorState, Notice } from '@/components/ui/states';
import { useProviderPanel } from '@/features/metadata/useProviderPanel';
import { apiFetch, type ApiOptions } from '@/lib/api';
import type { TmdbJobRef, TmdbTestResult, TvmazeSettings } from '@/lib/types';
import { TvmazeSettingsCard } from './TvmazeSettingsCard';

const KEY = ['admin', 'tvmaze'] as const;
const URL = '/api/admin/tvmaze';

export function TvmazePanel() {
  const client = useQueryClient();
  const settings = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => apiFetch<TvmazeSettings>(URL, { signal }),
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.activeJob ? 2_000 : false),
  });
  const { pending, message, run, finish } = useProviderPanel<'settings' | 'test' | 'fetch'>(settings.data?.activeJob?.jobId);

  const change = (options: ApiOptions, done: string) =>
    run('settings', async () => {
      client.setQueryData(KEY, await apiFetch<TvmazeSettings>(URL, options));
      return { tone: 'info', text: done };
    });

  if (settings.isPending) return <SkeletonList rows={3} />;
  if (!settings.data) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  const { consent, autoEnrich, activeJob, counts, lastError } = settings.data;

  return (
    <div className="flex flex-col gap-3">
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {lastError && <Notice tone="warning">Último erro do TVmaze: {lastError}</Notice>}
      <TvmazeSettingsCard
        consent={consent}
        autoEnrich={autoEnrich}
        busy={pending !== null}
        job={activeJob}
        counts={counts}
        // Autorizar já liga a busca automática; retirar o consentimento a desliga no servidor.
        onConsent={(next) =>
          void change(
            { method: 'PATCH', body: next ? { consent: true, autoEnrich: true } : { consent: false } },
            next ? 'TVmaze ativado.' : 'Autorização retirada.',
          )
        }
        onAutoEnrich={(next) => void change({ method: 'PATCH', body: { autoEnrich: next } }, 'Preferência salva.')}
        onTest={() =>
          void run('test', async () => {
            const result = await apiFetch<TmdbTestResult>(`${URL}/test`, { method: 'POST' });
            void settings.refetch();
            return { tone: result.ok ? 'info' : 'danger', text: result.message };
          })
        }
        onFetchLibrary={() =>
          void run('fetch', async () => {
            const { jobId } = await apiFetch<TmdbJobRef>(`${URL}/reprocess`, { method: 'POST', body: {} });
            const { data } = await settings.refetch();
            // Um lote curto pode terminar antes de aparecer em `activeJob`.
            if (data && !data.activeJob) return finish(jobId);
            return { tone: 'info', text: 'Busca iniciada. Você pode sair desta página.' };
          })
        }
      />
    </div>
  );
}
