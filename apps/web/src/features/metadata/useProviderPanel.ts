import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCan } from '@/features/auth/session';
import { invalidateCatalog } from '@/features/media/queries';
import { getErrorMessage } from '@/lib/utils';
import { bulkOutcome, type BulkOutcome } from './bulkOutcome';

/** Ações e acompanhamento de lote comuns aos painéis de cada fornecedor. */
export function useProviderPanel<P extends string>(activeJobId: string | undefined) {
  const client = useQueryClient();
  const canSeeJobs = useCan()('admin.access');
  const [pending, setPending] = useState<P | null>(null);
  const [message, setMessage] = useState<BulkOutcome | null>(null);
  const watched = useRef<string | undefined>(undefined);

  // Fora de andamento, capas e textos novos precisam aparecer no app; o desfecho vem do job.
  const finish = useCallback(
    (jobId: string) => {
      void invalidateCatalog(client);
      return bulkOutcome(jobId, canSeeJobs);
    },
    [client, canSeeJobs],
  );

  useEffect(() => {
    const ended = watched.current;
    watched.current = activeJobId;
    if (ended && !activeJobId) void finish(ended).then(setMessage);
  }, [activeJobId, finish]);

  // Sem useMutation de propósito: o cache de mutações guardaria a credencial enviada.
  async function run(action: P, task: () => Promise<BulkOutcome | null>) {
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

  return { pending, message, run, finish };
}
