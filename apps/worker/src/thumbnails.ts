import { generateArtworkForFile } from '@nexora/catalog';
import type { Prisma } from '@nexora/database';
import { log, PermanentError, type Context } from './context';

export async function generateArtwork(context: Context, fileId: string, force: boolean): Promise<Prisma.InputJsonValue> {
  const { prisma, guard, env } = context;
  const result = await generateArtworkForFile(
    { prisma, guard, cacheDir: env.cacheDir, ffmpegPath: env.ffmpegPath },
    fileId,
    { force },
  );
  if (result.failed.length) {
    log('warn', 'Miniatura não gerada', { fileId, failed: result.failed });
    // Nada saiu: o job não pode aparecer como concluído, e repetir sozinho não mudaria o resultado.
    if (!result.generated.length) {
      throw new PermanentError('Não foi possível gerar as miniaturas deste arquivo.', result);
    }
  }
  return result;
}
