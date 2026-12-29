/** Rótulos do contrato de apps/api/src/admin/jobs.ts (tipos em lib/types). */
import type { JobState, JobType } from '@/lib/types';

export const JOB_TYPES: Record<JobType, string> = {
  SCAN: 'Escaneamento',
  PROBE: 'Análise de arquivo',
  METADATA: 'Metadados',
  THUMBNAIL: 'Miniaturas',
  SUBTITLE: 'Legendas',
  TRANSCODE: 'Transcodificação',
  BACKUP: 'Backup',
  IMPORT: 'Importação',
  CLEANUP: 'Limpeza',
};

export const JOB_STATUS: Record<JobState, { label: string; tone: 'neutral' | 'info' | 'success' | 'danger' }> = {
  QUEUED: { label: 'Na fila', tone: 'neutral' },
  RUNNING: { label: 'Executando', tone: 'info' },
  COMPLETED: { label: 'Concluído', tone: 'success' },
  FAILED: { label: 'Falha', tone: 'danger' },
  CANCELLED: { label: 'Cancelado', tone: 'neutral' },
};

const COUNTERS: Record<string, string> = {
  found: 'encontrados',
  indexed: 'indexados',
  updated: 'atualizados',
  inbox: 'na caixa de entrada',
  failed: 'com falha',
  skipped: 'ignorados',
  unavailable: 'indisponíveis',
  restored: 'restaurados',
};

/** Miniaturas: o resultado traz listas do que foi gerado e do que ficou sem imagem. */
function artworkSummary(generated: unknown, failed: unknown): string | null {
  const done = Array.isArray(generated) ? generated.length : 0;
  const missing = Array.isArray(failed) ? failed.length : 0;
  const parts = [
    done > 0 && `${done.toLocaleString('pt-BR')} ${done === 1 ? 'imagem gerada' : 'imagens geradas'}`,
    missing > 0 && `${missing.toLocaleString('pt-BR')} sem imagem`,
  ].filter(Boolean);
  return parts.join(' · ') || null;
}

/** Resume o resultado sem despejar o JSON. */
export function resultSummary(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const record = result as Record<string, unknown>;
  if (Array.isArray(record.generated) || Array.isArray(record.failed)) return artworkSummary(record.generated, record.failed);
  const counters = Object.entries(COUNTERS)
    .filter(([key]) => typeof record[key] === 'number' && (key === 'found' || (record[key] as number) > 0))
    .map(([key, label]) => `${(record[key] as number).toLocaleString('pt-BR')} ${label}`);
  if (counters.length) return counters.join(' · ');
  if (typeof record.mediaItemId === 'string') return 'Mídia adicionada à biblioteca';
  if (typeof record.inboxFileId === 'string') return 'Enviado para a Caixa de entrada';
  return null;
}
