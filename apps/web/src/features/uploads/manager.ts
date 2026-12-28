import { DetailedError, Upload } from 'tus-js-client';
import { ApiError, apiFetch } from '@/lib/api';
import type { Paged } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { candidateKey, mimeTypeOf, type Candidate } from './files';
import {
  addSample,
  isActivity,
  isFinished,
  matchesTransfer,
  mergeServer,
  pickNext,
  pollDelay,
  serverState,
  speedOf,
  type Failure,
  type Sample,
  type StoredUpload,
  type Transfer,
  type UploadDto,
  type UploadMode,
} from './logic';

const ENDPOINT = '/api/uploads';
const CHUNK_SIZE = 64 * 1024 * 1024;
const RETRY_DELAYS = [0, 1000, 3000, 5000, 10_000, 20_000];
const EMIT_MS = 250;
const MAX_STORED = 200;
/** Maior que o alcance da listagem (500): o que foi limpo não reaparece. */
const MAX_DISMISSED = 2000;
/** Máximo aceito pela API; as páginas cobrem até 500 envios. */
const PAGE_LIMIT = 100;
const MAX_PAGES = 5;

export interface Destination {
  libraryId: string | null;
  libraryName: string | null;
  mode: UploadMode;
}

export interface ManagerEvents {
  onOutcome: (item: Transfer) => void;
  onUnauthorized: () => void;
}

interface Persisted {
  uploads: StoredUpload[];
  dismissed: string[];
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // armazenamento bloqueado: a retomada só vale nesta sessão
  }
}

const CONCURRENCY_KEY = 'nexora.uploads.concurrency';
const clampConcurrency = (value: unknown) => Math.min(4, Math.max(1, Math.floor(Number(value)) || 2));

/** Traduz o erro do tus em uma mensagem compreensível. */
function describeError(error: Error): { message: string; failure: Failure; status: number } {
  const response = error instanceof DetailedError ? error.originalResponse : null;
  const status = response?.getStatus() ?? 0;
  if (!status) {
    return { status, failure: 'network', message: 'Falha de rede. O envio pode continuar de onde parou.' };
  }
  if (status === 404) {
    return { status, failure: 'gone', message: 'O envio expirou, foi cancelado ou pertence a outro usuário.' };
  }
  let message: string | undefined;
  try {
    message = (JSON.parse(response!.getBody()) as { error?: { message?: string } }).error?.message;
  } catch {
    message = undefined;
  }
  const fallback: Record<number, string> = {
    401: 'Sua sessão expirou.',
    403: 'Você não tem permissão para enviar.',
    409: 'O servidor está em um ponto diferente do envio. Tente continuar.',
    413: 'O arquivo excede o tamanho máximo permitido.',
    415: 'Formato de vídeo não suportado.',
    423: 'O servidor ainda está gravando este envio. Tente em instantes.',
    507: 'Espaço insuficiente no servidor.',
  };
  const retryable = status >= 500 || status === 409 || status === 423;
  return {
    status,
    failure: retryable ? 'network' : 'rejected',
    message: message ?? fallback[status] ?? `O servidor respondeu com erro (${status}).`,
  };
}

/**
 * Dono da fila, dos envios tus e do acompanhamento. Fica fora do React: a UI assina
 * apenas o que precisa (useSyncExternalStore), sem re-renderizar o app a cada bloco.
 */
export class UploadManager {
  private items: Transfer[] = [];
  private concurrency = clampConcurrency(readJson(CONCURRENCY_KEY, 2));
  private readonly listeners = new Set<() => void>();
  private readonly files = new Map<string, File>();
  private readonly uploads = new Map<string, Upload>();
  private readonly samples = new Map<string, Sample[]>();
  private readonly emittedAt = new Map<string, number>();
  /** Cópia em memória do que foi limpo, caso o armazenamento esteja bloqueado. */
  private readonly dismissed = new Set<string>();
  private pollTimer: number | undefined;
  private pollAttempt = 0;
  private pollFailing = false;
  /** Muda a cada dispose: respostas antigas são descartadas. */
  private generation = 0;
  private sequence = 0;
  private events: ManagerEvents = { onOutcome: () => {}, onUnauthorized: () => {} };
  private readonly storageKey: string;

  constructor(userId: string) {
    this.storageKey = `nexora.uploads.${userId}`;
  }

  setEvents(events: ManagerEvents) {
    this.events = events;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getItems = () => this.items;
  getConcurrency = () => this.concurrency;
  /** Há processamento pendente, mas o servidor não está respondendo (as tentativas continuam). */
  getPollFailing = () => this.pollFailing;

  private setPollFailing(value: boolean) {
    if (this.pollFailing === value) return;
    this.pollFailing = value;
    this.emit();
  }

  /** Lê as páginas da listagem até `done` (ou acabarem). `null`: a sessão da fila mudou. */
  private async listPages(done: (dtos: UploadDto[]) => boolean): Promise<{ dtos: UploadDto[]; complete: boolean } | null> {
    const generation = this.generation;
    const dtos: UploadDto[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await apiFetch<Paged<UploadDto>>(`${ENDPOINT}?page=${page}&limit=${PAGE_LIMIT}`);
      if (generation !== this.generation) return null;
      dtos.push(...result.items);
      if (page >= (result.totalPages ?? 1)) return { dtos, complete: true };
      if (done(dtos)) break;
    }
    return { dtos, complete: false };
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }

  private commit(items: Transfer[]) {
    this.items = items;
    this.emit();
  }

  private find(key: string) {
    return this.items.find((item) => item.key === key);
  }

  private patch(key: string, changes: Partial<Transfer>) {
    this.commit(this.items.map((item) => (item.key === key ? { ...item, ...changes } : item)));
  }

  private persisted(): Persisted {
    const value = readJson<Partial<Persisted>>(this.storageKey, {});
    return { uploads: value.uploads ?? [], dismissed: value.dismissed ?? [] };
  }

  private remember(item: Transfer) {
    if (!item.serverId) return;
    const state = this.persisted();
    const entry: StoredUpload = {
      serverId: item.serverId,
      name: item.name,
      size: item.size,
      relativePath: item.relativePath,
      lastModified: item.lastModified,
    };
    writeJson(this.storageKey, {
      ...state,
      uploads: [entry, ...state.uploads.filter((other) => other.serverId !== item.serverId)].slice(0, MAX_STORED),
    });
  }

  private forget(ids: string[]) {
    for (const id of ids) this.dismissed.add(id);
    const state = this.persisted();
    writeJson(this.storageKey, {
      uploads: state.uploads.filter((entry) => !ids.includes(entry.serverId)),
      dismissed: [...new Set([...ids, ...state.dismissed])].slice(0, MAX_DISMISSED),
    });
  }

  setConcurrency(value: number) {
    this.concurrency = clampConcurrency(value);
    writeJson(CONCURRENCY_KEY, this.concurrency);
    this.emit();
    this.pump();
  }

  /** Retorna quantos arquivos já estavam na fila. */
  enqueue(candidates: Candidate[], destination: Destination): number {
    let duplicates = 0;
    for (const candidate of candidates) {
      const { file, relativePath } = candidate;
      const identity = candidateKey(candidate);
      const same = this.items.find(
        (item) =>
          item.owned &&
          !isFinished(item.phase) &&
          item.libraryId === destination.libraryId &&
          item.mode === destination.mode &&
          (item.relativePath || item.name) === (relativePath || file.name) &&
          matchesTransfer(file, item),
      );
      if (same) {
        // Envio interrompido do mesmo arquivo: retoma em vez de duplicar.
        if (!same.hasFile && same.phase === 'paused') this.attach(same.key, file);
        else duplicates += 1;
        continue;
      }
      const key = `local:${++this.sequence}:${identity}`;
      this.files.set(key, file);
      this.items = [
        ...this.items,
        {
          key,
          name: file.name,
          size: file.size,
          relativePath,
          lastModified: file.lastModified,
          ...destination,
          phase: 'queued',
          sent: 0,
          speed: 0,
          hasFile: true,
          local: true,
          owned: true,
        },
      ];
    }
    this.emit();
    this.pump();
    return duplicates;
  }

  private pump() {
    // Sem conexão a fila espera: iniciar só faria cada envio falhar em sequência.
    if (navigator.onLine === false) return;
    for (const key of pickNext(this.items, this.concurrency)) this.start(key);
  }

  private start(key: string) {
    const item = this.find(key);
    const file = this.files.get(key);
    if (!item?.owned || !file) return;

    const metadata: Record<string, string> = {
      filename: file.name,
      filetype: mimeTypeOf(file),
      mode: item.mode,
      fingerprint: `${item.relativePath || file.name}:${file.size}:${file.lastModified}`.slice(-300),
    };
    if (item.libraryId) metadata.libraryId = item.libraryId;
    // O servidor limita cada valor; caminhos enormes seguem sem essa dica.
    if (item.relativePath && new TextEncoder().encode(item.relativePath).length <= 1000) {
      metadata.relativePath = item.relativePath;
    }

    const stale = () => this.uploads.get(key) !== upload;
    const upload: Upload = new Upload(file, {
      // Com id conhecido só retoma: sem `endpoint`, o tus nunca cria outra sessão por conta própria.
      ...(item.serverId ? { uploadUrl: `${ENDPOINT}/${item.serverId}` } : { endpoint: ENDPOINT }),
      metadata,
      chunkSize: CHUNK_SIZE,
      retryDelays: RETRY_DELAYS,
      storeFingerprintForResuming: false,
      removeFingerprintOnSuccess: true,
      uploadDataDuringCreation: false,
      // O tus pode religar um envio abortado logo após o start; isto impede a requisição.
      onBeforeRequest: () => {
        if (stale()) throw new Error('Envio descartado.');
      },
      onShouldRetry: (error) => {
        if (stale()) return false;
        const status = error.originalResponse?.getStatus() ?? 0;
        return navigator.onLine !== false && (status < 400 || status >= 500 || status === 409 || status === 423);
      },
      onUploadUrlAvailable: () => {
        if (stale()) return;
        const serverId = upload.url?.split('/').pop();
        if (!serverId) return;
        // A listagem pode ter trazido a sessão antes desta resposta.
        this.items = this.items.filter((other) => other.key === key || other.serverId !== serverId);
        this.patch(key, { serverId });
        const current = this.find(key);
        if (current) this.remember(current);
      },
      onProgress: (sent) => {
        if (stale()) return;
        const now = Date.now();
        const samples = addSample(this.samples.get(key) ?? [], { time: now, bytes: sent });
        this.samples.set(key, samples);
        if (now - (this.emittedAt.get(key) ?? 0) < EMIT_MS && sent < file.size) return;
        this.emittedAt.set(key, now);
        this.patch(key, { sent, speed: speedOf(samples) });
      },
      onSuccess: () => {
        if (stale()) return;
        this.release(key);
        this.files.delete(key);
        this.patch(key, { phase: 'processing', sent: file.size, speed: 0, hasFile: false, error: undefined });
        this.watch(true);
        this.pump();
      },
      onError: (error) => {
        if (stale()) return;
        const { message, failure, status } = describeError(error);
        this.release(key);
        this.patch(key, { phase: 'failed', speed: 0, error: message, failure });
        const current = this.find(key);
        if (current) this.events.onOutcome(current);
        if (status === 401) this.events.onUnauthorized();
        else this.pump();
      },
    });

    this.uploads.set(key, upload);
    this.patch(key, { phase: 'uploading', error: undefined, failure: undefined, speed: 0 });
    upload.start();
  }

  /** Solta a instância tus sem encerrar a sessão no servidor. */
  private release(key: string) {
    const upload = this.uploads.get(key);
    this.uploads.delete(key);
    this.samples.delete(key);
    this.emittedAt.delete(key);
    void upload?.abort(false);
  }

  pause(key: string) {
    const item = this.find(key);
    if (!item?.owned || (item.phase !== 'uploading' && item.phase !== 'queued')) return;
    this.release(key);
    this.patch(key, { phase: 'paused', speed: 0 });
    this.pump();
  }

  resume(key: string) {
    const item = this.find(key);
    if (!item?.owned || item.phase !== 'paused' || !this.files.has(key)) return;
    this.patch(key, { phase: 'queued' });
    this.pump();
  }

  /** Pausa em lote: mudar um por vez faria o próximo da fila começar no meio. */
  pauseAll() {
    const keys = new Set(
      this.items
        .filter((item) => item.owned && (item.phase === 'uploading' || item.phase === 'queued'))
        .map((item) => item.key),
    );
    for (const key of keys) this.release(key);
    this.commit(this.items.map((item) => (keys.has(item.key) ? { ...item, phase: 'paused', speed: 0 } : item)));
  }

  resumeAll() {
    this.commit(
      this.items.map((item) =>
        item.owned && item.phase === 'paused' && this.files.has(item.key) ? { ...item, phase: 'queued' } : item,
      ),
    );
    this.pump();
  }

  /** Cancela o que está na fila, enviando ou pausado. Retorna quantos o servidor não confirmou. */
  async cancelAll(): Promise<number> {
    const keys = this.items
      .filter((item) => item.owned && (item.phase === 'uploading' || item.phase === 'queued' || item.phase === 'paused'))
      .map((item) => item.key);
    this.pauseAll();
    let failed = 0;
    for (const key of keys) await this.cancel(key).catch(() => (failed += 1));
    return failed;
  }

  /** A conexão voltou: retoma as falhas de rede do ponto salvo e libera a fila. */
  reconnect() {
    for (const item of this.items) {
      if (item.owned && item.phase === 'failed' && item.failure === 'network' && item.hasFile) void this.retry(item.key);
    }
    this.pump();
  }

  /** Reassocia o arquivo após recarregar a página. Retorna a mensagem de recusa, se houver. */
  attach(key: string, file: File): string | null {
    const item = this.find(key);
    if (!item) return 'Envio não encontrado.';
    if (!item.owned) return 'Este envio é de outro usuário e não pode ser retomado por você.';
    if (!matchesTransfer(file, item)) {
      return `Selecione exatamente o mesmo arquivo: “${item.name}”, com o mesmo tamanho e sem alterações.`;
    }
    this.files.set(key, file);
    this.patch(key, { hasFile: true, local: true, lastModified: file.lastModified, phase: 'queued', error: undefined });
    this.pump();
    return null;
  }

  async retry(key: string): Promise<void> {
    const item = this.find(key);
    if (!item?.owned || item.phase !== 'failed') return;
    if (item.failure === 'processing' && item.serverId) {
      const generation = this.generation;
      const dto = await apiFetch<UploadDto>(`${ENDPOINT}/${item.serverId}/reprocess`, { method: 'POST' });
      if (generation !== this.generation) return;
      this.patch(key, serverState(dto));
      this.watch(true);
      return;
    }
    if (!this.files.has(key)) {
      // Sem o arquivo em memória só resta pedir que o usuário o escolha.
      this.patch(key, { phase: 'paused', error: undefined, failure: undefined });
      return;
    }
    if (item.failure === 'gone') this.patch(key, { serverId: undefined, sent: 0 });
    this.patch(key, { phase: 'queued', error: undefined, failure: undefined });
    this.pump();
  }

  async cancel(key: string): Promise<void> {
    const item = this.find(key);
    if (!item?.owned) return;
    this.release(key);
    this.patch(key, { phase: 'paused', speed: 0 });
    if (item.serverId && item.failure !== 'gone') {
      const generation = this.generation;
      for (let attempt = 0; ; attempt += 1) {
        try {
          await apiFetch<void>(`${ENDPOINT}/${item.serverId}`, {
            method: 'DELETE',
            headers: { 'Tus-Resumable': '1.0.0' },
          });
          break;
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) break;
          // Logo após abortar, o servidor ainda pode estar gravando o último bloco.
          if (error instanceof ApiError && error.status === 423 && attempt < 5) {
            await new Promise((resolve) => window.setTimeout(resolve, 600));
            if (generation !== this.generation) return;
            continue;
          }
          if (generation === this.generation) {
            this.patch(key, { error: `Não foi possível cancelar. ${getErrorMessage(error)}` });
            this.pump();
          }
          throw error;
        }
      }
      if (generation !== this.generation) return;
    }
    this.files.delete(key);
    this.patch(key, { phase: 'cancelled', hasFile: false, error: undefined, failure: undefined });
    this.pump();
  }

  /** Tira da lista local (não apaga nada no servidor). */
  remove(keys: string[]) {
    const gone = this.items.filter((item) => keys.includes(item.key));
    for (const item of gone) {
      this.release(item.key);
      this.files.delete(item.key);
    }
    this.forget(gone.flatMap((item) => (item.serverId ? [item.serverId] : [])));
    this.commit(this.items.filter((item) => !keys.includes(item.key)));
    this.pump();
  }

  clearFinished() {
    this.remove(this.items.filter((item) => isFinished(item.phase)).map((item) => item.key));
  }

  /** Busca os envios conhecidos pelo servidor (inclusive os de antes de um F5). */
  async refresh(): Promise<void> {
    const page = await this.listPages(() => false);
    if (!page) return;
    this.pollFailing = false;
    const state = this.persisted();
    const before = new Map(this.items.map((item) => [item.key, item.phase]));
    this.commit(mergeServer(this.items, page.dtos, state.uploads, new Set([...state.dismissed, ...this.dismissed])));
    for (const item of this.items) {
      if (before.get(item.key) === 'processing' && item.phase !== 'processing') this.events.onOutcome(item);
    }
    this.watch(true);
  }

  private watch(reset: boolean) {
    if (reset) {
      this.pollAttempt = 0;
      window.clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
    if (this.pollTimer !== undefined) return;
    if (!this.items.some((item) => item.phase === 'processing' && item.serverId)) {
      this.setPollFailing(false);
      return;
    }
    this.pollTimer = window.setTimeout(() => void this.poll(), pollDelay(this.pollAttempt));
  }

  private applyPolled(key: string, dto: UploadDto) {
    if (this.find(key)?.phase !== 'processing') return;
    this.patch(key, serverState(dto));
    const current = this.find(key);
    if (current && current.phase !== 'processing') this.events.onOutcome(current);
  }

  /** Uma consulta em lote para tudo o que está em processamento. */
  private async poll() {
    const generation = this.generation;
    const pending = this.items.filter((item) => item.phase === 'processing' && item.serverId);
    try {
      const page = await this.listPages((dtos) => pending.every((item) => dtos.some((dto) => dto.id === item.serverId)));
      if (!page) return;
      const byId = new Map(page.dtos.map((dto) => [dto.id, dto]));
      const missing: Transfer[] = [];
      for (const item of pending) {
        const dto = byId.get(item.serverId!);
        if (dto) this.applyPolled(item.key, dto);
        else missing.push(item);
      }
      // Fora da listagem (antigos demais ou removidos): confirma um a um, poucos por rodada.
      for (const item of missing.slice(0, 5)) {
        try {
          const dto = await apiFetch<UploadDto>(`${ENDPOINT}/${item.serverId}`);
          if (generation !== this.generation) return;
          this.applyPolled(item.key, dto);
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 404) throw error;
          if (generation !== this.generation) return;
          this.patch(item.key, { phase: 'failed', failure: 'gone', error: 'O envio não existe mais no servidor.' });
        }
      }
      this.setPollFailing(false);
    } catch (error) {
      if (generation !== this.generation) return;
      if (error instanceof ApiError && error.status === 401) return this.events.onUnauthorized();
      this.setPollFailing(true);
    }
    if (generation !== this.generation) return;
    // Um sucesso pode ter reiniciado o timer durante as requisições.
    window.clearTimeout(this.pollTimer);
    this.pollTimer = undefined;
    this.pollAttempt += 1;
    this.watch(false);
  }

  hasPendingBytes() {
    return this.items.some((item) => item.hasFile && isActivity(item.phase) && item.phase !== 'processing');
  }

  /** Encerra rede, timers e memória (logout, sessão expirada). */
  dispose() {
    this.generation += 1;
    window.clearTimeout(this.pollTimer);
    this.pollTimer = undefined;
    this.pollFailing = false;
    for (const key of [...this.uploads.keys()]) this.release(key);
    this.files.clear();
    this.samples.clear();
    this.emittedAt.clear();
    this.commit([]);
  }
}
