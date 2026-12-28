import { describe, expect, it, vi } from 'vitest';
import { reprocessInbox } from '../src/maintenance';

vi.mock('@nexora/media', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nexora/media')>()),
  probeMedia: vi.fn(async () => ({ video: { width: 1, height: 1 } })),
}));

describe('reprocessamento da caixa de entrada', () => {
  it('não reabre um item encerrado enquanto o probe rodava', async () => {
    const updateMany = vi.fn(async () => ({ count: 0 }));
    const update = vi.fn();
    const item = {
      id: 'i',
      status: 'NEEDS_REVIEW',
      relativePath: 'a.mp4',
      originalFilename: 'a.mp4',
      storageLocation: null,
      uploadSession: { finalPath: '.incoming/x.bin' },
      library: null,
      suggestion: null,
    };
    const context = {
      prisma: { inboxFile: { findUnique: async () => item, updateMany, update } },
      env: { uploadsDir: '.', ffprobePath: 'ffprobe' },
    };
    await expect(reprocessInbox(context as never, 'i')).resolves.toEqual({ skipped: 'CLOSED' });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'i', status: { notIn: ['IMPORTED', 'IGNORED'] } } }),
    );
    expect(update).not.toHaveBeenCalled();
  });
});
