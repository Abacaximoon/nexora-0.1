import { generateArtworkForFile } from '@nexora/catalog';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermanentError } from '../src/context';
import { generateArtwork } from '../src/thumbnails';

vi.mock('@nexora/catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nexora/catalog')>()),
  generateArtworkForFile: vi.fn(),
}));

const generate = vi.mocked(generateArtworkForFile);
const context = { prisma: {}, guard: {}, env: { cacheDir: '/cache', ffmpegPath: 'ffmpeg' } } as never;

beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe('job de miniatura', () => {
  it('repassa o pedido forçado', async () => {
    generate.mockResolvedValue({ generated: ['media:POSTER'], failed: [] });
    await generateArtwork(context, 'f', true);
    expect(generate).toHaveBeenLastCalledWith(
      { prisma: {}, guard: {}, cacheDir: '/cache', ffmpegPath: 'ffmpeg' },
      'f',
      { force: true },
    );
  });

  it('nada gerado e algo falhou: falha permanente com o resumo', async () => {
    const result = { generated: [], failed: ['media:BACKDROP', 'media:POSTER'] };
    generate.mockResolvedValue(result);
    const error = await generateArtwork(context, 'f', false).then(() => null, (e: PermanentError) => e);
    expect(error).toBeInstanceOf(PermanentError);
    expect(error).toMatchObject({ message: 'Não foi possível gerar as miniaturas deste arquivo.', result });
  });

  it.each([
    ['parcial', { generated: ['media:POSTER'], failed: ['media:BACKDROP'] }],
    ['ignorado', { generated: [], failed: [], skipped: 'unavailable' as const }],
    ['nada a fazer', { generated: [], failed: [] }],
  ])('resultado %s conclui normalmente', async (_label, result) => {
    generate.mockResolvedValue(result);
    await expect(generateArtwork(context, 'f', false)).resolves.toEqual(result);
  });
});
