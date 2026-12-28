/** Contrato de apps/api/src/admin/jobs.ts. */
export const JOB_TYPES = {
  SCAN: 'Escaneamento',
  PROBE: 'Análise de arquivo',
  METADATA: 'Metadados',
  THUMBNAIL: 'Miniaturas',
  SUBTITLE: 'Legendas',
  TRANSCODE: 'Transcodificação',
  BACKUP: 'Backup',
  IMPORT: 'Importação',
  CLEANUP: 'Limpeza',
} as const;

export const JOB_STATUS = {
  QUEUED: { label: 'Na fila', tone: 'neutral' },
  RUNNING: { label: 'Executando', tone: 'info' },
  COMPLETED: { label: 'Concluído', tone: 'success' },
  FAILED: { label: 'Falha', tone: 'danger' },
  CANCELLED: { label: 'Cancelado', tone: 'neutral' },
} as const;

export interface Job {
  id: string;
  type: keyof typeof JOB_TYPES;
  status: keyof typeof JOB_STATUS;
  progress: number | null;
  error: string | null;
  attempts: number;
  result: unknown;
  targetId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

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

/** Resume o resultado sem despejar o JSON. */
export function resultSummary(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const record = result as Record<string, unknown>;
  const counters = Object.entries(COUNTERS)
    .filter(([key]) => typeof record[key] === 'number' && (key === 'found' || (record[key] as number) > 0))
    .map(([key, label]) => `${(record[key] as number).toLocaleString('pt-BR')} ${label}`);
  if (counters.length) return counters.join(' · ');
  if (typeof record.mediaItemId === 'string') return 'Mídia adicionada à biblioteca';
  if (typeof record.inboxFileId === 'string') return 'Enviado para a Caixa de entrada';
  return null;
}
