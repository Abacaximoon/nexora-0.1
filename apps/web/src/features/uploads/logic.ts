/** Regras puras das transferências (sem DOM nem rede). */
import type { InboxStatus } from '@/features/inbox/logic';

export interface UploadDto {
  id: string;
  /** Só o dono retoma, cancela ou reprocessa. */
  owned: boolean;
  fileName: string;
  sizeBytes: number;
  receivedBytes: number;
  status: 'PENDING' | 'UPLOADING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  progressPercent: number;
  mimeType: string | null;
  libraryId: string | null;
  libraryName: string | null;
  mode: 'auto' | 'inbox';
  processing: {
    inboxFileId: string | null;
    inboxStatus: InboxStatus | null;
    mediaItemId: string | null;
    error: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export type UploadMode = 'auto' | 'inbox';

export type Phase =
  | 'queued'
  | 'uploading'
  | 'paused'
  | 'processing'
  | 'completed'
  | 'awaiting'
  | 'ignored'
  | 'failed'
  | 'cancelled';

/** network: retoma do ponto salvo. processing: reprocessa. gone: a sessão sumiu, recomeça. */
export type Failure = 'network' | 'processing' | 'gone' | 'rejected';

export interface Transfer {
  key: string;
  serverId?: string;
  name: string;
  size: number;
  relativePath?: string;
  lastModified?: number;
  libraryId: string | null;
  libraryName: string | null;
  mode: UploadMode;
  phase: Phase;
  sent: number;
  /** bytes por segundo; 0 enquanto não há amostras suficientes. */
  speed: number;
  /** Há um `File` em memória (dá para enviar sem reselecionar). */
  hasFile: boolean;
  /** Iniciado neste navegador. */
  local: boolean;
  /** `false`: envio de outro usuário, somente leitura. */
  owned: boolean;
  inboxStatus?: InboxStatus | null;
  error?: string;
  failure?: Failure;
  inboxFileId?: string | null;
  mediaItemId?: string | null;
}

export const PHASE_LABEL: Record<Phase, string> = {
  queued: 'Na fila',
  uploading: 'Enviando',
  paused: 'Pausado',
  processing: 'Processando',
  completed: 'Concluído',
  awaiting: 'Aguardando organização',
  ignored: 'Ignorado',
  failed: 'Falha',
  cancelled: 'Cancelado',
};

export const isFinished = (phase: Phase) =>
  phase === 'completed' || phase === 'awaiting' || phase === 'ignored' || phase === 'cancelled';

/** O envio incompleto de outra pessoa pode estar em andamento: não é uma pausa daqui. */
export const statusLabel = (item: Pick<Transfer, 'phase' | 'owned'>) =>
  !item.owned && item.phase === 'paused' ? 'Envio incompleto' : PHASE_LABEL[item.phase];

/** O que a interface pode oferecer; nada que o servidor recusaria. */
export function actionsFor(item: Pick<Transfer, 'phase' | 'owned' | 'hasFile' | 'mediaItemId' | 'inboxFileId'>) {
  const { phase, owned } = item;
  const paused = owned && phase === 'paused';
  const inbox = item.inboxFileId && (phase === 'awaiting' || phase === 'ignored') ? item.inboxFileId : null;
  return {
    pause: owned && (phase === 'uploading' || phase === 'queued'),
    resume: paused && item.hasFile,
    reselect: paused && !item.hasFile,
    retry: owned && phase === 'failed',
    cancel: owned && (phase === 'uploading' || phase === 'queued' || phase === 'paused' || phase === 'failed'),
    // Só tira da lista local: não chama o servidor.
    remove: isFinished(phase) || phase === 'failed',
    media: phase === 'completed' ? (item.mediaItemId ?? null) : null,
    inbox: inbox ? `/inbox?${phase === 'ignored' ? 'status=IGNORED&' : ''}item=${inbox}` : null,
  };
}

export const isActivity = (phase: Phase) => phase === 'queued' || phase === 'uploading' || phase === 'processing';

export function phaseOf(dto: UploadDto): Phase {
  switch (dto.status) {
    case 'PENDING':
    case 'UPLOADING':
      return 'paused';
    case 'PROCESSING':
      return 'processing';
    case 'FAILED':
      return 'failed';
    case 'CANCELLED':
      return 'cancelled';
    case 'COMPLETED': {
      const result = dto.processing;
      // O status do item manda: uma duplicata fica aberta mesmo já tendo o id da mídia existente.
      const inbox = result?.inboxStatus;
      if (inbox === 'IGNORED') return 'ignored';
      return inbox && inbox !== 'IMPORTED' ? 'awaiting' : 'completed';
    }
  }
}

/** Campos que o servidor manda sobre uma transferência. */
export function serverState(dto: UploadDto): Partial<Transfer> {
  const phase = phaseOf(dto);
  return {
    serverId: dto.id,
    owned: dto.owned,
    inboxStatus: dto.processing?.inboxStatus ?? null,
    name: dto.fileName,
    size: dto.sizeBytes,
    sent: dto.status === 'PENDING' || dto.status === 'UPLOADING' ? dto.receivedBytes : dto.sizeBytes,
    libraryId: dto.libraryId,
    libraryName: dto.libraryName,
    mode: dto.mode,
    phase,
    speed: 0,
    error: dto.processing?.error ?? (phase === 'failed' ? 'O processamento falhou.' : undefined),
    failure: phase === 'failed' ? 'processing' : undefined,
    inboxFileId: dto.processing?.inboxFileId ?? null,
    mediaItemId: dto.processing?.mediaItemId ?? null,
  };
}

export interface StoredUpload {
  serverId: string;
  name: string;
  size: number;
  relativePath?: string;
  lastModified?: number;
}

/** Junta a lista do servidor às transferências em memória, sem duplicar por id. */
export function mergeServer(
  items: Transfer[],
  dtos: UploadDto[],
  stored: StoredUpload[],
  dismissed: ReadonlySet<string>,
): Transfer[] {
  const next = [...items];
  for (const dto of dtos) {
    if (dismissed.has(dto.id)) continue;
    const index = next.findIndex((item) => item.serverId === dto.id);
    const state = serverState(dto);
    const current = next[index];
    if (current) {
      // Quem está enviando agora sabe mais que o servidor.
      if (current.phase === 'uploading' || current.phase === 'queued') continue;
      if (state.phase === 'paused' && current.phase === 'failed') continue;
      next[index] = { ...current, ...state };
      continue;
    }
    const known = stored.find((entry) => entry.serverId === dto.id);
    next.push({
      ...(state as Transfer),
      key: `server:${dto.id}`,
      relativePath: known?.relativePath,
      lastModified: known?.lastModified,
      hasFile: false,
      local: known !== undefined,
    });
  }
  return next;
}

/** O arquivo reselecionado precisa ser o mesmo do envio interrompido. */
export function matchesTransfer(
  file: { name: string; size: number; lastModified: number },
  item: Pick<Transfer, 'name' | 'size' | 'lastModified'>,
): boolean {
  return (
    file.name === item.name &&
    file.size === item.size &&
    (item.lastModified === undefined || file.lastModified === item.lastModified)
  );
}

/** Chaves dos próximos da fila, respeitando o limite de envios simultâneos. */
export function pickNext(items: readonly Pick<Transfer, 'key' | 'phase'>[], concurrency: number): string[] {
  const free = concurrency - items.filter((item) => item.phase === 'uploading').length;
  if (free <= 0) return [];
  return items
    .filter((item) => item.phase === 'queued')
    .slice(0, free)
    .map((item) => item.key);
}

export interface Sample {
  time: number;
  bytes: number;
}

const WINDOW_MS = 5000;

/** Média móvel: guarda as amostras dos últimos segundos. */
export function addSample(samples: Sample[], sample: Sample): Sample[] {
  return [...samples.filter((entry) => sample.time - entry.time <= WINDOW_MS), sample];
}

export function speedOf(samples: Sample[]): number {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last || last.time - first.time < 500) return 0;
  return Math.max(0, ((last.bytes - first.bytes) / (last.time - first.time)) * 1000);
}

export const etaSeconds = (remaining: number, speed: number): number | null =>
  speed > 0 && remaining >= 0 ? Math.ceil(remaining / speed) : null;

export const percentOf = (item: Pick<Transfer, 'sent' | 'size'>) =>
  item.size > 0 ? Math.min(100, Math.floor((item.sent / item.size) * 100)) : 0;

/** Progresso geral das transferências não finalizadas. */
export function overallProgress(items: readonly Transfer[]) {
  let sent = 0;
  let total = 0;
  for (const item of items) {
    if (isFinished(item.phase) || item.phase === 'failed') continue;
    sent += Math.min(item.sent, item.size);
    total += item.size;
  }
  return { sent, total, percent: total ? Math.floor((sent / total) * 100) : 0 };
}

/** 1,5–2 s no começo, depois recua até 15 s. `null` encerra o polling. */
export function pollDelay(attempt: number): number | null {
  if (attempt >= 200) return null;
  if (attempt < 10) return 1500;
  if (attempt < 30) return 2000;
  return Math.min(15_000, Math.round(2000 * 1.2 ** (attempt - 29)));
}
