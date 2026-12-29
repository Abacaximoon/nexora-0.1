import { useQueryClient } from '@tanstack/react-query';
import { SkeletonList } from '@/components/ui/display';
import { SectionTitle } from '@/components/ui/headers';
import { ErrorState } from '@/components/ui/states';
import { useProviderPanel } from '@/features/metadata/useProviderPanel';
import { apiFetch, type ApiOptions } from '@/lib/api';
import type { TmdbJobRef, TmdbSettings, TmdbTestResult } from '@/lib/types';
import { tmdbKey, useTmdbSettings } from './queries';
import { TmdbSettingsForm, type TmdbPending } from './TmdbSettingsForm';

export function TmdbPanel() {
  const client = useQueryClient();
  const settings = useTmdbSettings();
  const { pending, message, run, finish } = useProviderPanel<NonNullable<TmdbPending>>(settings.data?.activeJob?.jobId);

  const change = (action: NonNullable<TmdbPending>, path: string, options: ApiOptions, done: string) =>
    run(action, async () => {
      client.setQueryData(tmdbKey, await apiFetch<TmdbSettings>(path, options));
      return { tone: 'info', text: done };
    });

  return (
    <section aria-label="TMDB" className="flex flex-col gap-4">
      <SectionTitle>TMDB (opcional)</SectionTitle>
      <p className="text-sm text-muted">
        Capas, sinopses e elenco de filmes e séries em português, com a sua credencial do The Movie Database.
      </p>
      {settings.isPending ? (
        <SkeletonList rows={3} />
      ) : !settings.data ? (
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <TmdbSettingsForm
          settings={settings.data}
          pending={pending}
          message={message}
          onSaveCredential={(credential) =>
            change('credential', '/api/admin/tmdb/credential', { method: 'PUT', body: { credential } }, 'Credencial salva.')
          }
          onRemove={() => void change('remove', '/api/admin/tmdb/credential', { method: 'DELETE' }, 'Credencial removida.')}
          onConsent={(consent) =>
            void change('consent', '/api/admin/tmdb', { method: 'PATCH', body: { consent } }, consent ? 'Envio autorizado.' : 'Autorização retirada.')
          }
          onAutoEnrich={(autoEnrich) =>
            void change('auto', '/api/admin/tmdb', { method: 'PATCH', body: { autoEnrich } }, 'Preferência salva.')
          }
          onTest={() =>
            void run('test', async () => {
              const result = await apiFetch<TmdbTestResult>('/api/admin/tmdb/test', { method: 'POST' });
              void settings.refetch();
              return { tone: result.ok ? 'info' : 'danger', text: result.message };
            })
          }
          onReprocess={(refresh) =>
            void run('refresh', async () => {
              const { jobId } = await apiFetch<TmdbJobRef>('/api/admin/tmdb/reprocess', { method: 'POST', body: { refresh } });
              const { data } = await settings.refetch();
              // Um lote curto pode terminar antes de aparecer em `activeJob`.
              if (data && !data.activeJob) return finish(jobId);
              return { tone: 'info', text: 'Busca iniciada. Você pode sair desta página.' };
            })
          }
        />
      )}
    </section>
  );
}
