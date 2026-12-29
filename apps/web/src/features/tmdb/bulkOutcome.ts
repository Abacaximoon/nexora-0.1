import { resultSummary } from '@/features/admin/jobs';
import { apiFetch } from '@/lib/api';
import type { Job, Paged, TmdbBulkJobResult } from '@/lib/types';

export type BulkOutcome = { tone: 'info' | 'warning' | 'danger'; text: string };

const unconfirmed = (canSeeJobs: boolean): BulkOutcome => ({
  tone: 'info',
  text: `A busca não está mais em andamento. ${
    canSeeJobs ? 'Confira o resultado em Processamento.' : 'Peça a quem administra o servidor para conferir o resultado em Processamento.'
  }`,
});

function describe(job: Job): BulkOutcome | null {
  if (job.status === 'FAILED') {
    return { tone: 'danger', text: `A busca falhou. ${job.error ?? 'Veja os detalhes em Processamento.'} Parte das obras pode ter sido atualizada.` };
  }
  if (job.status === 'CANCELLED') return { tone: 'warning', text: 'A busca foi cancelada antes de terminar.' };
  const result = job.result as Partial<TmdbBulkJobResult> | null;
  if (job.status !== 'COMPLETED' || typeof result?.total !== 'number' || typeof result.failed !== 'number') return null;
  const summary = resultSummary(result);
  if (result.failed === 0) return { tone: 'info', text: `Busca concluída. ${summary}.` };
  if (result.failed >= result.total) {
    return { tone: 'danger', text: `A busca falhou em todas as obras (${summary}). Veja os detalhes em Processamento.` };
  }
  return { tone: 'warning', text: `Busca concluída parcialmente: ${summary}. Veja os detalhes em Processamento.` };
}

/**
 * O lote sumir de `activeJob` não diz como ele terminou: só o job confirma. A lista de jobs exige
 * `admin.access` e não há consulta por id.
 */
export async function bulkOutcome(jobId: string, canSeeJobs: boolean): Promise<BulkOutcome> {
  if (!canSeeJobs) return unconfirmed(false);
  try {
    const { items } = await apiFetch<Paged<Job>>('/api/admin/jobs?type=METADATA&limit=100');
    const job = items.find((entry) => entry.id === jobId);
    return (job && describe(job)) || unconfirmed(true);
  } catch {
    return unconfirmed(true);
  }
}