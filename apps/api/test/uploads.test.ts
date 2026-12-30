import 'reflect-metadata';
import { ensureUploadDirs, uploadFiles } from '@nexora/catalog';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UploadsService } from '../src/uploads/uploads.service';

const MIB = 1024 * 1024;
const RESERVE = 100 * MIB;
const owner = { id: 'u', role: { name: 'User' }, permissions: ['media.upload'] } as never;

describe('PATCH: tamanho e reserva de espaço', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'nexora-up-'));
    await ensureUploadDirs(dir);
    await writeFile(path.join(dir, uploadFiles.partial('id')), '');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  function setup(free: number[]) {
    const update = vi.fn(async () => ({}));
    const row = {
      id: 'id',
      userId: 'u',
      status: 'PENDING',
      totalBytes: BigInt(20 * MIB),
      receivedBytes: 0n,
      expiresAt: new Date(Date.now() + 60_000),
    };
    const uploads = new UploadsService(
      { uploadSession: { findUnique: async () => row, update } } as never,
      {} as never,
      {} as never,
      { uploadsDir: dir, uploadReserveBytes: RESERVE, uploadExpiryDays: 1 } as never,
      {} as never,
    );
    const freeBytes = vi.fn(async () => free.shift() ?? 0);
    Object.assign(uploads, { freeBytes });
    return { uploads, update, freeBytes };
  }

  const request = (chunks: number, headers: Record<string, string> = {}) =>
    Object.assign(Readable.from(Array.from({ length: chunks }, () => Buffer.alloc(MIB))), {
      setTimeout: () => undefined,
      headers: {
        'content-type': 'application/offset+octet-stream',
        'upload-offset': '0',
        'content-length': String(chunks * MIB),
        ...headers,
      },
    }) as never;
  const response = { setHeader: vi.fn() } as never;

  it.each([
    ['sem Content-Length', { 'content-length': '' }],
    ['zero', { 'content-length': '0' }],
    ['chunked', { 'transfer-encoding': 'chunked' }],
  ])('recusa %s com 411', async (_label, headers) => {
    const { uploads } = setup([]);
    await expect(uploads.append('id', owner, request(1, headers), response)).rejects.toMatchObject({
      code: 'LENGTH_REQUIRED',
    });
  });

  it('exige que o restante inteiro caiba antes de gravar', async () => {
    const { uploads, update } = setup([RESERVE + 19 * MIB]);
    await expect(uploads.append('id', owner, request(1), response)).rejects.toMatchObject({
      code: 'INSUFFICIENT_STORAGE',
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('para no meio quando o disco enche, mantendo o offset gravado', async () => {
    // Antes do PATCH, 1º bloco de 8 MiB; no 2º bloco o espaço acabou.
    const { uploads, update, freeBytes } = setup([RESERVE + 20 * MIB, RESERVE + 8 * MIB, RESERVE]);
    await expect(uploads.append('id', owner, request(20), response)).rejects.toMatchObject({
      code: 'INSUFFICIENT_STORAGE',
    });
    expect(freeBytes).toHaveBeenCalledTimes(3);
    expect((await stat(path.join(dir, uploadFiles.partial('id')))).size).toBe(8 * MIB);
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ receivedBytes: BigInt(8 * MIB) }) }),
    );
  });
});

describe('limite diário de envio', () => {
  const service = (sent: bigint | null, limit: number) => {
    const aggregate = vi.fn(async () => ({ _sum: { totalBytes: sent } }));
    const uploads = new UploadsService({ uploadSession: { aggregate } } as never, {} as never, {} as never, { userDailyUploadBytes: limit } as never, {} as never);
    const check = (bytes: number, role = 'User') =>
      (uploads as unknown as { assertDailyLimit(bytes: number, user: object): Promise<void> }).assertDailyLimit(bytes, { id: 'u', role: { name: role } });
    return { check, aggregate };
  };

  it('soma o que já foi enviado e recusa o que passa do limite', async () => {
    await expect(service(60n, 100).check(40)).resolves.toBeUndefined();
    await expect(service(60n, 100).check(41)).rejects.toMatchObject({ code: 'UPLOAD_LIMIT_REACHED', status: 429 });
    await expect(service(null, 100).check(100)).resolves.toBeUndefined();
  });

  it('não vale para administradores nem com limite zero', async () => {
    const admin = service(1000n, 100);
    await expect(admin.check(1, 'Administrator')).resolves.toBeUndefined();
    expect(admin.aggregate).not.toHaveBeenCalled();
    await expect(service(1000n, 0).check(1)).resolves.toBeUndefined();
  });
});
