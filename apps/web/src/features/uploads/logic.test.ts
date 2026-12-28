import { describe, expect, it } from 'vitest';
import { addToSelection, collectEntries, type EntryLike } from './files';
import {
  actionsFor,
  addSample,
  etaSeconds,
  mergeServer,
  phaseOf,
  pickNext,
  PHASE_LABEL,
  pollDelay,
  speedOf,
  statusLabel,
  type Transfer,
  type UploadDto,
} from './logic';
import type { InboxStatus } from '@/features/inbox/logic';

const file = (name: string, size = 3, lastModified = 1) => new File(['x'.repeat(size)], name, { lastModified });

const fileEntry = (path: string): EntryLike => ({
  isFile: true,
  isDirectory: false,
  fullPath: path,
  file: (success) => success(file(path.split('/').pop()!)),
});

function directory(path: string, batches: EntryLike[][]): EntryLike {
  return {
    isFile: false,
    isDirectory: true,
    fullPath: path,
    createReader: () => {
      let next = 0;
      return { readEntries: (success) => success(batches[next++] ?? []) };
    },
  };
}

describe('coleta de arquivos', () => {
  it('lê pastas em lotes até o fim e preserva o caminho relativo', async () => {
    const tree = directory('/Serie', [
      [fileEntry('/Serie/a.mkv')],
      [directory('/Serie/T2', [[fileEntry('/Serie/T2/b.mp4'), fileEntry('/Serie/T2/.DS_Store')]])],
    ]);
    const { files, unreadable } = await collectEntries([tree, fileEntry('/solto.mp4')]);
    expect(files.map((entry) => entry.relativePath)).toEqual(['Serie/a.mkv', 'Serie/T2/b.mp4', undefined]);
    expect(unreadable).toBe(0);
  });

  it('ignora lixo, conta formatos não suportados e não repete arquivos', () => {
    const first = addToSelection({ files: [], unsupported: 0 }, [
      { file: file('a.mkv') },
      { file: file('notas.txt') },
      { file: file('Thumbs.db') },
      { file: file('.oculto.mp4') },
      { file: file('b.MP4'), relativePath: '/pasta/b.MP4' },
    ]);
    const second = addToSelection(first, [{ file: file('a.mkv') }, { file: file('a.mkv', 4) }]);
    expect(second.files.map((entry) => entry.relativePath ?? entry.file.name)).toEqual(['a.mkv', 'pasta/b.MP4', 'a.mkv']);
    expect(second.unsupported).toBe(1);
  });
});

describe('velocidade e tempo restante', () => {
  it('usa só as amostras recentes', () => {
    let samples = addSample([], { time: 0, bytes: 0 });
    samples = addSample(samples, { time: 6000, bytes: 600 });
    samples = addSample(samples, { time: 8000, bytes: 4600 });
    expect(speedOf(samples)).toBe(2000);
    expect(etaSeconds(5000, speedOf(samples))).toBe(3);
  });

  it('não inventa valores sem amostras', () => {
    expect(speedOf([{ time: 0, bytes: 10 }])).toBe(0);
    expect(etaSeconds(100, 0)).toBeNull();
  });
});

describe('fila', () => {
  const items = [
    { key: 'a', phase: 'uploading' },
    { key: 'b', phase: 'paused' },
    { key: 'c', phase: 'queued' },
    { key: 'd', phase: 'queued' },
  ] as const;

  it('respeita o limite de envios simultâneos', () => {
    expect(pickNext(items, 1)).toEqual([]);
    expect(pickNext(items, 2)).toEqual(['c']);
    expect(pickNext(items, 4)).toEqual(['c', 'd']);
  });

  it('encerra o polling depois do limite e recua com o tempo', () => {
    expect(pollDelay(0)).toBe(1500);
    expect(pollDelay(100)).toBe(30_000);
    expect(pollDelay(100_000)).toBe(30_000);
  });
});

const dto = (patch: Partial<UploadDto> = {}): UploadDto => ({
  id: 'u1',
  owned: true,
  fileName: 'a.mkv',
  sizeBytes: 100,
  receivedBytes: 40,
  status: 'UPLOADING',
  progressPercent: 40,
  mimeType: null,
  libraryId: null,
  libraryName: null,
  mode: 'inbox',
  processing: null,
  createdAt: '',
  updatedAt: '',
  completedAt: null,
  ...patch,
});

describe('estado vindo do servidor', () => {
  const completed = (mediaItemId: string | null, inboxStatus: InboxStatus | null) =>
    phaseOf(
      dto({ status: 'COMPLETED', processing: { mediaItemId, inboxFileId: inboxStatus && 'i', inboxStatus, error: null } }),
    );

  it('distingue concluído de aguardando organização', () => {
    expect(PHASE_LABEL[completed('m', null)]).toBe('Concluído');
    expect(PHASE_LABEL[completed('m', 'IMPORTED')]).toBe('Concluído');
    expect(PHASE_LABEL[completed(null, 'NEW')]).toBe('Aguardando organização');
    expect(PHASE_LABEL[completed('m', 'NEEDS_REVIEW')]).toBe('Aguardando organização');
    expect(PHASE_LABEL[completed(null, 'IGNORED')]).toBe('Ignorado');
  });

  it('mescla sem duplicar e sem sobrescrever o envio em andamento', () => {
    const merged = mergeServer([], [dto()], [], new Set());
    expect(merged).toMatchObject([{ phase: 'paused', sent: 40, hasFile: false, local: false }]);
    expect(mergeServer(merged, [dto({ receivedBytes: 60 })], [], new Set())).toHaveLength(1);
    const active: Transfer[] = [{ ...merged[0]!, phase: 'uploading', sent: 90 }];
    expect(mergeServer(active, [dto()], [], new Set())[0]).toMatchObject({ phase: 'uploading', sent: 90 });
    expect(mergeServer([], [dto()], [], new Set(['u1']))).toEqual([]);
  });
});

describe('ações disponíveis', () => {
  const offered = (dtoPatch: Partial<UploadDto>, patch: Partial<Transfer> = {}) => {
    const item = { ...mergeServer([], [dto(dtoPatch)], [], new Set())[0]!, ...patch };
    return { label: statusLabel(item), ...actionsFor(item) };
  };

  it('não oferece ações de servidor em envio de outro usuário', () => {
    for (const status of ['UPLOADING', 'FAILED', 'PROCESSING'] as const) {
      expect(offered({ owned: false, status })).toMatchObject({
        pause: false,
        resume: false,
        reselect: false,
        retry: false,
        cancel: false,
      });
    }
    expect(offered({ owned: false }).label).toBe('Envio incompleto');
    expect(offered({}).reselect).toBe(true);
  });

  it('leva o item ignorado ao filtro de ignorados', () => {
    const processing = { inboxFileId: 'i', inboxStatus: 'IGNORED' as const, mediaItemId: null, error: null };
    expect(offered({ status: 'COMPLETED', processing })).toMatchObject({
      label: 'Ignorado',
      inbox: '/inbox?status=IGNORED&item=i',
      media: null,
      cancel: false,
      remove: true,
    });
  });
});
