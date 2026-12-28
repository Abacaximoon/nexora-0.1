import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UploadDto } from '@/lib/types';
import { UploadManager } from './manager';

/** Envios sintéticos. */
const dto = (id: string, status: UploadDto['status']): UploadDto => ({
  id,
  owned: true,
  fileName: `${id}.mkv`,
  sizeBytes: 10,
  receivedBytes: 10,
  status,
  progressPercent: 100,
  mimeType: 'video/x-matroska',
  libraryId: null,
  libraryName: null,
  mode: 'inbox',
  processing: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  completedAt: null,
});

const page = (items: UploadDto[], totalPages = 1) =>
  new Response(JSON.stringify({ items, page: 1, limit: 100, total: items.length, totalPages }), { status: 200 });

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('UploadManager: acompanhamento', () => {
  it('consulta em lote, sobrevive a falhas de rede e não desiste', async () => {
    let offline = false;
    let status: UploadDto['status'] = 'PROCESSING';
    const fetch = vi.fn(async (_url: string) => {
      if (offline) throw new TypeError('offline');
      return page(['a', 'b', 'c'].map((id) => dto(id, status)));
    });
    vi.stubGlobal('fetch', fetch);
    const manager = new UploadManager('u');
    const onOutcome = vi.fn();
    manager.setEvents({ onOutcome, onUnauthorized: vi.fn() });
    await manager.refresh();

    fetch.mockClear();
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/uploads?page=1&limit=100']);

    offline = true;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(manager.getPollFailing()).toBe(true);
    expect(manager.getItems().every((item) => item.phase === 'processing')).toBe(true);

    offline = false;
    status = 'COMPLETED';
    await vi.advanceTimersByTimeAsync(30_000);
    expect(manager.getPollFailing()).toBe(false);
    expect(onOutcome).toHaveBeenCalledTimes(3);
    manager.dispose();
  });

  it('lê além da primeira página', async () => {
    const fetch = vi.fn(async (url: string) => page([dto(url.includes('page=1') ? 'a' : 'b', 'COMPLETED')], 2));
    vi.stubGlobal('fetch', fetch);
    const manager = new UploadManager('u');
    await manager.refresh();
    expect(manager.getItems().map((item) => item.serverId)).toEqual(['a', 'b']);
    manager.dispose();
  });
});
