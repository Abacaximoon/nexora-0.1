import {
  buildSuggestion,
  importIntoLibrary,
  ImportError,
  json,
  resolveUpload,
} from '@nexora/catalog';
import type { Prisma, UploadSession } from '@nexora/database';
import { computeSha256, identify, MediaError, pathExists, probeMedia, type ProbeResult } from '@nexora/media';
import path from 'node:path';
import { PermanentError, type Context, type Report } from './context';

/** Caminho usado só para identificação; nunca para acessar o disco. */
function parsingName(upload: UploadSession): string {
  const relative = upload.relativePath;
  if (!relative) return upload.fileName;
  return relative.split(/[\\/]/).pop() === upload.fileName ? relative : `${relative}/${upload.fileName}`;
}

export async function importUpload(
  context: Context,
  uploadId: string,
  report: Report,
): Promise<Prisma.InputJsonValue> {
  const { prisma, env, guard } = context;
  const upload = await prisma.uploadSession.findUnique({
    where: { id: uploadId },
    include: { library: true, inboxFile: true },
  });
  if (!upload) throw new PermanentError('Upload não encontrado.');
  if (upload.status !== 'PROCESSING') return json({ skipped: upload.status });

  const fail = async (message: string): Promise<never> => {
    // O arquivo recebido é mantido para inspeção e reprocessamento.
    await prisma.uploadSession.update({ where: { id: uploadId }, data: { status: 'FAILED', error: message } });
    throw new PermanentError(message);
  };

  const source = upload.finalPath ? resolveUpload(env.uploadsDir, upload.finalPath) : null;
  if (!source || !(await pathExists(source))) return fail('O arquivo recebido não foi encontrado.');

  let probe: ProbeResult;
  try {
    probe = await probeMedia(source, { ffprobePath: env.ffprobePath, fileName: upload.fileName });
  } catch (error) {
    if (error instanceof MediaError && error.code !== 'FFMPEG_UNAVAILABLE') return fail(error.message);
    throw error;
  }
  await report(20);

  const checksum = upload.checksum ?? (await computeSha256(source));
  if (!upload.checksum) await prisma.uploadSession.update({ where: { id: uploadId }, data: { checksum } });
  await report(60);

  const { library } = upload;
  const name = parsingName(upload);
  const identification = identify(name, library?.type ?? 'MIXED');
  const complete = { status: 'COMPLETED' as const, error: null, completedAt: upload.completedAt ?? new Date() };

  const toInbox = async (reason: string | null, conflict?: 'DUPLICATE', mediaItemId?: string) => {
    const data = {
      libraryId: upload.libraryId,
      mediaItemId: mediaItemId ?? null,
      relativePath: name,
      originalFilename: upload.fileName,
      bytes: upload.totalBytes,
      status:
        identification.identity && identification.confidence >= 0.8 && !reason
          ? ('MATCHED' as const)
          : ('NEEDS_REVIEW' as const),
      probe: json(probe),
      error: reason,
      suggestion: buildSuggestion({
        identification,
        probe,
        filename: upload.fileName,
        relativePath: name,
        libraryType: library?.type ?? null,
        conflict,
      }),
    };
    const [inbox] = await prisma.$transaction([
      prisma.inboxFile.upsert({
        where: { uploadSessionId: uploadId },
        create: { ...data, uploadSessionId: uploadId },
        update: data,
      }),
      prisma.uploadSession.update({ where: { id: uploadId }, data: complete }),
      prisma.auditLog.create({
        data: { action: 'upload.inbox', userId: upload.userId, targetType: 'UploadSession', targetId: uploadId },
      }),
    ]);
    return json({ inboxFileId: inbox.id });
  };

  const confident = identification.identity !== null && identification.confidence >= 0.8;
  if (upload.mode !== 'AUTO' || !library?.autoOrganize || !identification.identity || !confident) {
    return toInbox(null);
  }

  const duplicate = await prisma.mediaFile.findFirst({
    where: {
      checksum,
      version: {
        OR: [
          { mediaItem: { libraryId: library.id } },
          { episode: { season: { series: { mediaItem: { libraryId: library.id } } } } },
        ],
      },
    },
    include: { version: { include: { episode: { include: { season: true } } } } },
  });
  if (duplicate) {
    return toInbox(
      'Um arquivo com o mesmo conteúdo já existe nesta biblioteca.',
      'DUPLICATE',
      duplicate.version.mediaItemId ?? duplicate.version.episode!.season.seriesId,
    );
  }

  try {
    const result = await importIntoLibrary(prisma, guard, {
      source,
      libraryId: library.id,
      identity: identification.identity,
      probe,
      checksum,
      originalFilename: path.basename(upload.fileName),
      organize: true,
      finalize: async (tx, registration) => {
        await tx.uploadSession.update({
          where: { id: uploadId },
          data: {
            ...complete,
            finalPath: null,
            metadata: json({ ...(upload.metadata as object | null), mediaItemId: registration.mediaItemId }),
          },
        });
        await tx.auditLog.create({
          data: {
            action: 'media.imported',
            userId: upload.userId,
            targetType: 'MediaItem',
            targetId: registration.mediaItemId,
          },
        });
      },
    });
    return json({ mediaItemId: result.mediaItemId, episodeId: result.episodeId });
  } catch (error) {
    if (error instanceof ImportError) return toInbox(error.message);
    throw error;
  }
}
