import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UploadDto } from '@/lib/types';
import { actionsFor, mergeServer, statusLabel } from './logic';
import { UploadManager } from './manager';

const tus = vi.hoisted(() => ({ started: [] as string[] }));
vi.mock('tus-js-client', () => ({
  DetailedError: class extends Error {},
  Upload: class {
    url = null;
    constructor(private file: File) {}
    start() {
      tus.started.push(this.file.name);
    }
    abort() {
      return Promise.resolve();
    }
  },
}));

const target = { libraryId: 'l', libraryName: 'L', mode: 'auto' } as const;
const files = (...names: string[]) => names.map((name) => ({ file: new File(['abc'], name, { lastModified: 1 }) }));
const phases = (manager: UploadManager) => manager.getItems().map((item) => item.phase);

/** DTO sintético. */
const dto = (patch: object = {}) =>
  ({
    id: 'u1',
    owned: true,
    fileName: 'a.mkv',
    sizeBytes: 3,
    receivedBytes: 3,
    status: 'COMPLETED',
    libraryId: 'l',
    libraryName: 'L',
    mode: 'auto',
    processing: { mediaItemId: 'm', inboxFileId: null, inboxStatus: null, error: null },
    ...patch,
  }) as UploadDto;

beforeEach(() => {
  tus.started.length = 0;
  window.localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('UploadManager: fila', () => {
  it('pausa e cancela todos sem iniciar o próximo da fila no caminho', async () => {
    const manager = new UploadManager('u');
    manager.enqueue(files('a.mkv', 'b.mkv', 'c.mkv', 'd.mkv'), target);
    expect(tus.started).toEqual(['a.mkv', 'b.mkv']);
    manager.pauseAll();
    expect(phases(manager)).toEqual(['paused', 'paused', 'paused', 'paused']);
    expect(tus.started).toHaveLength(2);
    manager.resumeAll();
    expect(tus.started).toHaveLength(4);
    expect(await manager.cancelAll()).toBe(0);
    expect(phases(manager)).toEqual(['cancelled', 'cancelled', 'cancelled', 'cancelled']);
    expect(tus.started).toHaveLength(4);
  });

  it('sem conexão não inicia; ao reconectar inicia cada um uma única vez', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const manager = new UploadManager('u');
    manager.enqueue(files('a.mkv'), target);
    expect(tus.started).toEqual([]);
    online.mockReturnValue(true);
    manager.reconnect();
    manager.reconnect();
    expect(tus.started).toEqual(['a.mkv']);
  });

  it('concluídos limpos não voltam depois de recarregar', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ items: [dto()], totalPages: 1 }), { status: 200 })),
    );
    const first = new UploadManager('u');
    await first.refresh();
    first.clearFinished();
    await first.refresh();
    expect(first.getItems()).toEqual([]);
    const reloaded = new UploadManager('u');
    await reloaded.refresh();
    expect(reloaded.getItems()).toEqual([]);
  });
});

describe('duplicatas', () => {
  const item = (patch: object) => mergeServer([], [dto(patch)], [], new Set())[0]!;

  it('ignorada pelo servidor não é sucesso e leva à mídia existente', () => {
    const skipped = item({ duplicate: true });
    expect(skipped.phase).toBe('duplicate');
    expect(statusLabel(skipped)).toBe('Já existe (não adicionado)');
    expect(actionsFor(skipped)).toMatchObject({ media: 'm', remove: true, cancel: false });
  });

  it('em conflito fica para revisão na Caixa de entrada', () => {
    const review = item({
      duplicate: true,
      processing: { mediaItemId: 'm', inboxFileId: 'i', inboxStatus: 'NEEDS_REVIEW', error: null },
    });
    expect(review.phase).toBe('awaiting');
    expect(statusLabel(review)).toBe('Possível duplicata — revisar');
  });
});