import {
  artworkUrl,
  artworkUrlOfType,
  enqueueArtworkJob,
  generateArtworkForFile,
  publishJob,
  recentArtworkFailure,
  removeOrphanArtwork,
  versionNeedsArtwork,
} from '@nexora/catalog';
import { Prisma } from '@nexora/database';
import { MediaError, PathGuard } from '@nexora/media';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Arquivos sintéticos em diretório temporário; banco e FFmpeg simulados. */
let dir: string;
let cache: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'nexora-art-'));
  cache = path.join(dir, 'cache');
  await mkdir(path.join(dir, 'media'));
  await writeFile(path.join(dir, 'media', 'video.mp4'), 'x');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

interface Row {
  id: string;
  type: string;
  mediaItemId?: string;
  episodeId?: string;
  localPath: string | null;
  remoteUrl: string | null;
  isPrimary?: boolean;
  width?: number;
  height?: number;
}
type Where = { where: { mediaItemId?: string; episodeId?: string; type?: string } };

const images = async () => (await readdir(path.join(cache, 'thumbnails')).catch(() => [])).sort();

function setup(owner: 'movie' | 'episode', rows: Row[] = [], overrides: object = {}) {
  const file = {
    id: 'f',
    availability: 'AVAILABLE',
    relativePath: 'video.mp4',
    probe: null,
    storageLocation: { path: path.join(dir, 'media') },
    version:
      owner === 'movie'
        ? { durationSeconds: 1000, mediaItemId: 'm', episodeId: null, episode: null }
        : {
            durationSeconds: 1000,
            mediaItemId: null,
            episodeId: 'e',
            episode: { id: 'e', season: { seriesId: 's' } },
          },
    ...overrides,
  };
  let next = 0;
  const matches = (row: Row, { where }: Where) =>
    (!where.mediaItemId || row.mediaItemId === where.mediaItemId) &&
    (!where.episodeId || row.episodeId === where.episodeId) &&
    (!where.type || row.type === where.type);
  const db = {
    mediaFile: { findUnique: vi.fn(async (): Promise<typeof file | null> => file) },
    artwork: {
      findMany: async (args: Where) => rows.filter((row) => matches(row, args)),
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        for (const id of where.id.in) rows.splice(rows.findIndex((row) => row.id === id), 1);
      },
      create: async ({ data }: { data: Omit<Row, 'id' | 'remoteUrl'> }) => {
        rows.push({ id: `a${(next += 1)}`, remoteUrl: null, ...data });
      },
    },
    $executeRaw: vi.fn(),
    $transaction: async (run: (tx: unknown) => unknown) => run(db),
  };
  const extract = vi.fn(async (_video: string, output: string, _options: { timestampSeconds: number }) => {
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, 'jpeg sintético');
  });
  const context = {
    prisma: db as never,
    guard: new PathGuard([path.join(dir, 'media')]),
    cacheDir: cache,
    ffmpegPath: 'ffmpeg',
    extract,
  };
  const run = (force = false) => generateArtworkForFile(context, 'f', { force });
  return { db, rows, extract, run };
}

describe('URLs de arte', () => {
  const art = (extra: object) => ({ id: 'a', type: 'POSTER' as const, remoteUrl: null, localPath: null, ...extra });

  it('prefere a arte externa, senão a rota local', () => {
    expect(artworkUrl(art({ remoteUrl: 'https://img/x.jpg', localPath: 'thumbnails/x.jpg' }))).toBe('https://img/x.jpg');
    expect(artworkUrl(art({ localPath: 'thumbnails/x.jpg' }))).toBe('/api/artwork/a');
    expect(artworkUrl(art({}))).toBeNull();
  });

  it('escolhe por tipo, com a externa antes da local', () => {
    const list = [
      art({ id: 'local', localPath: 'thumbnails/x.jpg' }),
      art({ id: 'fora', remoteUrl: 'https://img/y.jpg' }),
    ];
    expect(artworkUrlOfType(list, 'POSTER')).toBe('https://img/y.jpg');
    expect(artworkUrlOfType(list.slice(0, 1), 'POSTER')).toBe('/api/artwork/local');
    expect(artworkUrlOfType(list, 'BACKDROP')).toBeNull();
  });
});

describe('arte faltando', () => {
  interface Stored {
    type: string;
    mediaItemId?: string;
    episodeId?: string;
    localPath: string | null;
    remoteUrl: string | null;
  }
  const rows: Stored[] = [];
  const prisma = {
    artwork: {
      findMany: async ({ where }: { where: { mediaItemId?: string; episodeId?: string; type: { in: string[] } } }) =>
        rows.filter(
          (row) =>
            row.mediaItemId === where.mediaItemId &&
            row.episodeId === where.episodeId &&
            where.type.in.includes(row.type),
        ),
    },
  } as never;
  beforeEach(() => void rows.splice(0));

  async function stored(owner: { mediaItemId: string } | { episodeId: string }, type: string) {
    const localPath = `thumbnails/${type}.jpg`;
    await mkdir(path.join(cache, 'thumbnails'), { recursive: true });
    await writeFile(path.join(cache, localPath), 'jpeg sintético');
    rows.push({ ...owner, type, localPath, remoteUrl: null });
  }
  const movie = () => versionNeedsArtwork(prisma, { episodeId: null, mediaItemId: 'm' }, cache);
  const episode = () =>
    versionNeedsArtwork(prisma, { episodeId: 'e', mediaItemId: null, episode: { season: { seriesId: 's' } } }, cache);

  it('obra precisa de capa e fundo, com os arquivos no cache', async () => {
    await expect(movie()).resolves.toBe(true);
    await stored({ mediaItemId: 'm' }, 'BACKDROP');
    await expect(movie()).resolves.toBe(true);
    await stored({ mediaItemId: 'm' }, 'POSTER');
    await expect(movie()).resolves.toBe(false);
    await rm(path.join(cache, 'thumbnails', 'POSTER.jpg'));
    await expect(movie()).resolves.toBe(true);
  });

  it('episódio precisa da miniatura e da capa e fundo da série', async () => {
    await stored({ mediaItemId: 's' }, 'BACKDROP');
    await stored({ mediaItemId: 's' }, 'POSTER');
    await expect(episode()).resolves.toBe(true);
    await stored({ episodeId: 'e' }, 'THUMBNAIL');
    await expect(episode()).resolves.toBe(false);
    rows.splice(rows.findIndex((row) => row.type === 'POSTER'), 1);
    await expect(episode()).resolves.toBe(true);
    await stored({ mediaItemId: 's' }, 'POSTER');
    await rm(cache, { recursive: true, force: true });
    await expect(episode()).resolves.toBe(true);
  });

  it('arte externa conta como presente e valor fora do cache não', async () => {
    rows.push({ mediaItemId: 'm', type: 'BACKDROP', localPath: null, remoteUrl: 'https://img/b.jpg' });
    rows.push({ mediaItemId: 'm', type: 'POSTER', localPath: '../media/video.mp4', remoteUrl: null });
    await expect(movie()).resolves.toBe(true);
    rows[1]!.remoteUrl = 'https://img/p.jpg';
    await expect(movie()).resolves.toBe(false);
  });
});

describe('fila', () => {
  it('miniaturas têm nome próprio e prioridade menor que os demais jobs', async () => {
    const add = vi.fn(async (_name: string, _data: unknown, _options: { priority?: number }) => undefined);
    const create = vi.fn(async ({ data }: { data: object }) => ({ id: 'j', ...data }));
    const prisma = { processingJob: { create } } as never;
    await enqueueArtworkJob(prisma, { add } as never, 'f', true);
    expect(create).toHaveBeenCalledWith({
      data: { type: 'THUMBNAIL', targetId: 'f', payload: { fileId: 'f', force: true }, dedupeKey: 'THUMBNAIL:f' },
    });
    expect(add.mock.calls[0]![0]).toBe('thumbnail');
    expect(add.mock.calls[0]![2].priority).toBeGreaterThan(0);
    await publishJob({ add } as never, { id: 'k', type: 'IMPORT' });
    expect(add.mock.calls[1]![2]).not.toHaveProperty('priority');
  });
});

describe('pedido forçado com job ativo', () => {
  type Job = { id: string; status: string; dedupeKey: string | null; payload: Prisma.JsonValue };
  const duplicate = () => new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });

  /** Tabela em memória com a chave única de deduplicação. */
  function active(status: string, force: boolean) {
    const jobs: Job[] = [{ id: 'j1', status, dedupeKey: 'THUMBNAIL:f', payload: { fileId: 'f', force } }];
    const processingJob = {
      create: async ({ data }: { data: Omit<Job, 'id' | 'status'> }) => {
        if (jobs.some((job) => job.dedupeKey === data.dedupeKey)) throw duplicate();
        const job = { id: `j${jobs.length + 1}`, status: 'QUEUED', ...data };
        jobs.push(job);
        return { ...job };
      },
      findUnique: async ({ where }: { where: { dedupeKey: string } }) => {
        const job = jobs.find((entry) => entry.dedupeKey === where.dedupeKey);
        return job ? { ...job } : null;
      },
      updateMany: vi.fn(async ({ where, data }: { where: Partial<Job>; data: Partial<Job> }) => {
        const hits = jobs.filter((job) => Object.entries(where).every(([key, value]) => job[key as keyof Job] === value));
        for (const job of hits) Object.assign(job, data);
        return { count: hits.length };
      }),
    };
    const add = vi.fn(async () => undefined);
    const enqueue = (forced: boolean) =>
      enqueueArtworkJob({ processingJob } as never, { add } as never, 'f', forced);
    return { jobs, processingJob, add, enqueue };
  }

  it('job na fila passa a ser forçado, sem criar outro', async () => {
    const { jobs, add, enqueue } = active('QUEUED', false);
    await expect(enqueue(true)).resolves.toMatchObject({ created: false, job: { id: 'j1', payload: { force: true } } });
    expect(jobs).toEqual([expect.objectContaining({ id: 'j1', payload: { fileId: 'f', force: true } })]);
    expect(add).not.toHaveBeenCalled();
  });

  it('job em execução libera a chave e ganha um sucessor forçado', async () => {
    const { jobs, add, enqueue } = active('RUNNING', false);
    await expect(enqueue(true)).resolves.toMatchObject({ created: true, job: { id: 'j2' } });
    expect(jobs).toMatchObject([
      { id: 'j1', status: 'RUNNING', dedupeKey: null, payload: { force: false } },
      { id: 'j2', status: 'QUEUED', dedupeKey: 'THUMBNAIL:f', payload: { force: true } },
    ]);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('job assumido pelo worker entre a leitura e a escrita também ganha sucessor', async () => {
    const { jobs, processingJob, enqueue } = active('QUEUED', false);
    processingJob.updateMany.mockImplementationOnce(async () => {
      jobs[0]!.status = 'RUNNING';
      return { count: 0 };
    });
    await expect(enqueue(true)).resolves.toMatchObject({ created: true });
    expect(jobs.map((job) => job.dedupeKey)).toEqual([null, 'THUMBNAIL:f']);
  });

  it.each([
    ['QUEUED', true, true],
    ['RUNNING', true, true],
    ['QUEUED', false, false],
    ['RUNNING', false, false],
  ])('ativo %s (force %s), pedido force %s: nada muda', async (status, current, requested) => {
    const { jobs, processingJob, add, enqueue } = active(status, current);
    await expect(enqueue(requested)).resolves.toMatchObject({ created: false, job: { id: 'j1' } });
    expect(jobs).toHaveLength(1);
    expect(processingJob.updateMany).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });
});

describe('falha recente', () => {
  const HOUR = 3_600_000;
  interface Job {
    id: string;
    status: string;
    result: Prisma.JsonValue;
    createdAt: Date;
    finishedAt: Date | null;
  }
  const job = (id: string, status: string, hoursAgo: number, extra: Partial<Job> = {}): Job => ({
    id,
    status,
    result: status === 'FAILED' ? { generated: [], failed: ['media:POSTER'] } : null,
    createdAt: new Date(Date.now() - hoursAgo * HOUR),
    finishedAt: new Date(Date.now() - hoursAgo * HOUR),
    ...extra,
  });
  /** Devolve o mais recente, como o banco faria com a ordenação pedida. */
  function recent(jobs: Job[]) {
    const findFirst = vi.fn(async (_args: object) =>
      [...jobs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))[0] ?? null,
    );
    return { findFirst, check: () => recentArtworkFailure({ processingJob: { findFirst } } as never, 'f') };
  }

  it('bloqueia só com falha de extração recente no job mais novo', async () => {
    const { findFirst, check } = recent([job('a', 'FAILED', 1)]);
    await expect(check()).resolves.toBe(true);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { type: 'THUMBNAIL', targetId: 'f' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
    // Sem finishedAt, vale a criação.
    await expect(recent([job('a', 'FAILED', 23, { finishedAt: null })]).check()).resolves.toBe(true);
  });

  it.each([
    ['sem job', []],
    ['fora da janela', [job('a', 'FAILED', 25)]],
    ['fora da janela, sem finishedAt', [job('a', 'FAILED', 25, { finishedAt: null })]],
    ['sem result (Redis ou FFmpeg fora)', [job('a', 'FAILED', 1, { result: null })]],
    ['failed vazio', [job('a', 'FAILED', 1, { result: { generated: [], failed: [] } })]],
    ['result sem failed', [job('a', 'FAILED', 1, { result: { generated: [] } })]],
    ['concluído depois', [job('a', 'FAILED', 2), job('b', 'COMPLETED', 1)]],
    ['na fila depois', [job('a', 'FAILED', 2), job('b', 'QUEUED', 1, { finishedAt: null })]],
    ['em execução depois', [job('a', 'FAILED', 2), job('b', 'RUNNING', 1, { finishedAt: null })]],
  ])('%s: não bloqueia', async (_label, jobs) => {
    await expect(recent(jobs).check()).resolves.toBe(false);
  });
});

describe('arte da série durante o scan', () => {
  it('consulta cada série uma vez, sem mudar a resposta', async () => {
    const findMany = vi.fn(async ({ where }: { where: { episodeId?: string; mediaItemId?: string } }) =>
      where.episodeId ? [{ type: 'THUMBNAIL', localPath: null, remoteUrl: 'https://img/e.jpg' }] : [],
    );
    const memo = new Map<string, boolean>();
    const needs = (episodeId: string) =>
      versionNeedsArtwork(
        { artwork: { findMany } } as never,
        { episodeId, mediaItemId: null, episode: { season: { seriesId: 's' } } },
        cache,
        memo,
      );
    await expect(needs('e1')).resolves.toBe(true);
    await expect(needs('e2')).resolves.toBe(true);
    expect(findMany.mock.calls.filter(([args]) => args.where.mediaItemId)).toHaveLength(1);
    expect(memo.get('s')).toBe(true);
  });
});

describe('geração de arte', () => {
  it('episódio gera a miniatura e, uma única vez, capa e fundo da série', async () => {
    const { db, rows, extract, run } = setup('episode');
    await expect(run()).resolves.toEqual({
      generated: ['episode:THUMBNAIL', 'series:BACKDROP', 'series:POSTER'],
      failed: [],
    });
    expect(rows.map((r) => [r.episodeId ?? r.mediaItemId, r.type, r.width, r.height, r.isPrimary])).toEqual([
      ['e', 'THUMBNAIL', 640, 360, true],
      ['s', 'BACKDROP', 1280, 720, true],
      ['s', 'POSTER', 480, 720, true],
    ]);
    for (const row of rows) expect(row.localPath).toMatch(/^thumbnails\/[0-9a-f-]{36}\.jpg$/);
    const [still, backdrop, poster] = extract.mock.calls.map((call) => call[2].timestampSeconds);
    expect(backdrop).toBe(poster);
    expect(still).not.toBe(backdrop);
    expect(db.$executeRaw).toHaveBeenCalledTimes(3);

    await expect(run()).resolves.toEqual({ generated: [], failed: [] });
    const before = rows.map((r) => r.localPath);
    // force refaz só a miniatura do episódio; a arte da série fica.
    await expect(run(true)).resolves.toEqual({ generated: ['episode:THUMBNAIL'], failed: [] });
    expect(rows.map((r) => r.localPath)).toEqual(expect.arrayContaining(before.slice(1)));
    expect(rows.map((r) => r.localPath)).not.toContain(before[0]);
    expect(await images()).toEqual(rows.map((r) => r.localPath!.slice('thumbnails/'.length)).sort());
  });

  it('refaz a arte cujo arquivo sumiu do cache', async () => {
    const { rows, run } = setup('movie');
    await run();
    await rm(cache, { recursive: true, force: true });
    await expect(run()).resolves.toEqual({ generated: ['media:BACKDROP', 'media:POSTER'], failed: [] });
    expect(rows).toHaveLength(2);
  });

  it('não troca arte externa', async () => {
    const remote = { id: 'r', type: 'POSTER', mediaItemId: 'm', localPath: null, remoteUrl: 'https://img/p.jpg' };
    const { rows, run } = setup('movie', [remote]);
    await expect(run(true)).resolves.toEqual({ generated: ['media:BACKDROP'], failed: [] });
    expect(rows.filter((r) => r.type === 'POSTER')).toEqual([remote]);
  });

  it('falha de extração mantém a anterior e segue; sem FFmpeg o job falha', async () => {
    const { rows, extract, run } = setup('movie');
    await run();
    const before = rows.map((r) => r.localPath).sort();
    const broken = new MediaError('THUMBNAIL_FAILED', 'Não foi possível gerar a miniatura.');
    extract.mockClear();
    extract.mockRejectedValueOnce(broken).mockRejectedValueOnce(broken);
    await expect(run(true)).resolves.toEqual({ generated: ['media:POSTER'], failed: ['media:BACKDROP'] });
    expect(rows.find((r) => r.type === 'BACKDROP')!.localPath).toMatch(/^thumbnails/);
    expect(before).toContain(rows.find((r) => r.type === 'BACKDROP')!.localPath);
    expect(await images()).toHaveLength(2);
    extract.mockRejectedValue(new MediaError('FFMPEG_UNAVAILABLE', 'FFmpeg não está disponível no servidor.'));
    await expect(run(true)).rejects.toMatchObject({ code: 'FFMPEG_UNAVAILABLE' });
  });

  it('se o salto falhar, tenta uma única vez no começo do vídeo', async () => {
    const { rows, extract, run } = setup('movie');
    const broken = new MediaError('THUMBNAIL_FAILED', 'Não foi possível gerar a miniatura.');
    extract.mockRejectedValueOnce(broken);
    await expect(run()).resolves.toEqual({ generated: ['media:BACKDROP', 'media:POSTER'], failed: [] });
    const [first, retry] = extract.mock.calls;
    expect(first![2].timestampSeconds).toBeGreaterThan(0);
    expect(retry![2].timestampSeconds).toBe(0);
    expect(retry![1]).not.toBe(first![1]);
    expect(rows).toHaveLength(2);

    extract.mockClear();
    extract.mockRejectedValue(broken);
    await expect(run(true)).resolves.toEqual({ generated: [], failed: ['media:BACKDROP', 'media:POSTER'] });
    expect(extract).toHaveBeenCalledTimes(4);

    // Já no começo (vídeo de até 0,5 s), não há o que tentar de novo.
    const short = setup('movie', [], {
      version: { durationSeconds: 0.4, mediaItemId: 'm', episodeId: null, episode: null },
    });
    short.extract.mockRejectedValue(broken);
    await short.run();
    expect(short.extract).toHaveBeenCalledTimes(2);
  });

  // Precisa de FFmpeg real: defina FFMPEG_PATH.
  it.skipIf(!process.env.FFMPEG_PATH)(
    'duração maior que a real ainda gera a imagem pelo começo',
    async () => {
      const video = path.join(dir, 'media', 'curto.mp4');
      execFileSync(process.env.FFMPEG_PATH!, [
        '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=160x90:rate=5',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video,
      ]);
      const { db } = setup('movie', [], {
        relativePath: 'curto.mp4',
        version: { durationSeconds: 5000, mediaItemId: 'm', episodeId: null, episode: null },
      });
      const context = {
        prisma: db as never,
        guard: new PathGuard([path.join(dir, 'media')]),
        cacheDir: cache,
        ffmpegPath: process.env.FFMPEG_PATH!,
      };
      await expect(generateArtworkForFile(context, 'f')).resolves.toEqual({
        generated: ['media:BACKDROP', 'media:POSTER'],
        failed: [],
      });
      expect(await images()).toHaveLength(2);
    },
    60_000,
  );

  it('ignora arquivo inexistente, indisponível ou fora das raízes', async () => {
    const missing = setup('movie');
    missing.db.mediaFile.findUnique.mockResolvedValue(null);
    await expect(missing.run()).resolves.toMatchObject({ skipped: 'missing' });
    await expect(setup('movie', [], { availability: 'UNAVAILABLE' }).run()).resolves.toMatchObject({
      skipped: 'unavailable',
    });
    const outside = setup('movie', [], { relativePath: '../fora.mp4' });
    await expect(outside.run()).resolves.toEqual({ generated: [], failed: [], skipped: 'path' });
    expect(outside.extract).not.toHaveBeenCalled();
  });
});

describe('limpeza do cache', () => {
  it('apaga só imagens próprias, antigas e sem referência', async () => {
    const folder = path.join(cache, 'thumbnails');
    await mkdir(folder, { recursive: true });
    const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
    const referenced = `${id(1)}.jpg`;
    const orphan = `${id(2)}.jpg`;
    const temporary = `${id(3)}.tmp-${id(4)}.jpg`;
    const recent = `${id(5)}.jpg`;
    for (const name of [referenced, orphan, temporary, recent, 'foto-de-terceiro.jpg']) {
      await writeFile(path.join(folder, name), 'x');
      if (name !== recent) await utimes(path.join(folder, name), new Date(0), new Date(0));
    }
    const prisma = { artwork: { findMany: async () => [{ localPath: `thumbnails/${referenced}` }] } } as never;
    await expect(removeOrphanArtwork({ prisma, cacheDir: cache })).resolves.toBe(2);
    expect(await images()).toEqual([referenced, recent, 'foto-de-terceiro.jpg'].sort());
    await expect(removeOrphanArtwork({ prisma, cacheDir: path.join(dir, 'vazio') })).resolves.toBe(0);
  });
});
