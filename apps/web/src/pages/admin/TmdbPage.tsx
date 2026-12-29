import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { SkeletonList } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { ErrorState } from '@/components/ui/states';
import { invalidateCatalog } from '@/features/media/queries';
import { tmdbKey, useTmdbSettings } from '@/features/tmdb/queries';
import { TmdbSettingsForm, type TmdbPending } from '@/features/tmdb/TmdbSettingsForm';
import { apiFetch, type ApiOptions } from '@/lib/api';
import { useDocumentTitle } from '@/lib/hooks';
import type { TmdbJobRef, TmdbSettings, TmdbTestResult } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

type Message = { tone: 'info' | 'danger'; text: string };

export default function TmdbPage() {
  useDocumentTitle('TMDB');
  const client = useQueryClient();
  const settings = useTmdbSettings();
  const [pending, setPending] = useState<TmdbPending>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const running = Boolean(settings.data?.activeJob);
  const wasRunning = useRef(false);

  // Terminado o lote, capas e textos novos precisam aparecer no restante do app.
  useEffect(() => {
    if (wasRunning.current && !running) {
      setMessage({ tone: 'info', text: 'Busca concluída.' });
      void invalidateCatalog(client);
    }
    wasRunning.current = running;
  }, [client, running]);

  // Sem useMutation de propósito: o cache de mutações guardaria a credencial enviada.
  async function run(action: TmdbPending, task: () => Promise<Message | null>) {
    setPending(action);
    setMessage(null);
    try {
      setMessage(await task());
      return true;
    } catch (error) {
      setMessage({ tone: 'danger', text: getErrorMessage(error) });
      return false;
    } finally {
      setPending(null);
    }
  }

  const change = (action: TmdbPending, path: string, options: ApiOptions, done: string) =>
    run(action, async () => {
      client.setQueryData(tmdbKey, await apiFetch<TmdbSettings>(path, options));
      return { tone: 'info', text: done };
    });

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader title="TMDB" description="Capas, sinopses e elenco do The Movie Database, em português." />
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
              await apiFetch<TmdbJobRef>('/api/admin/tmdb/reprocess', { method: 'POST', body: { refresh } });
              await settings.refetch();
              return { tone: 'info', text: 'Busca iniciada. Você pode sair desta página.' };
            })
          }
        />
      )}
    </div>
  );
}
