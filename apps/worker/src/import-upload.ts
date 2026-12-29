import {
  buildSuggestion,
  DuplicateError,
  importIntoLibrary,
  ImportError,
  json,
  LibraryMismatchError,
  resolveUpload,
  uploadFiles,
} from '@nexora/catalog';
import type { Prisma, UploadSession } from '@nexora/database';
import {
  computeSha256,
  identify,
  identifyForImport,
  MediaError,
  pathExists,
  probeMedia,
  type ProbeResult,
} from '@nexora/media';
import { ADMINISTRATOR_ROLE } from '@nexora/shared';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { log, PermanentError, queueArtwork, queueMetadata, type Context, type Report } from './context';

const ACCESS_LOST = 'Seu acesso à biblioteca de destino mudou. O arquivo aguarda revisão.';
const LIBRARY_GONE = 'A biblioteca de destino não existe mais. Escolha outra para importar o arquivo.';

/** O upload saiu de PROCESSING (cancelado, encerrado ou concluído por outro job). */
class UploadClosedError extends Error {}
class AccessRevokedError extends Error {}

/** Permissões no momento do processamento, não no do envio. */
async function canImport(db: Prisma.TransactionClient, userId: string, libraryId: string): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      isActive: true,
      role: {
        select: {
          name: true,
          permissions: { select: { permission: { select: { code: true } } } },
          libraryAccess: { where: { libraryId }, select: { libraryId: true } },
        },
      },
    },
  });
  if (!user?.isActive) return false;
  if (user.role.name === ADMINISTRATOR_ROLE) return true;
  return (
    user.role.libraryAccess.length > 0 && user.role.permissions.some((p) => p.permission.code === 'media.upload')
  );
}

/** Só o temporário deste upload; seguro repetir. */
async function removeOwnSource(uploadsDir: string, uploadId: string): Promise<void> {
  await rm(resolveUpload(uploadsDir, uploadFiles.incoming(uploadId)), { force: true }).catch((error: unknown) =>
    log('warn', 'Temporário de upload não removido', { uploadId, error: (error as Error).message }),
  );
}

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
  if (upload.status !== 'PROCESSING') {
    // Queda entre confirmar no banco e apagar a origem já importada ou descartada.
    if (upload.status === 'COMPLETED' && !upload.finalPath) await removeOwnSource(env.uploadsDir, uploadId);
    return json({ skipped: upload.status });
  }

  const fail = async (message: string): Promise<never> => {
    // O arquivo recebido é mantido para inspeção e reprocessamento.
    await prisma.uploadSession.updateMany({
      where: { id: uploadId, status: 'PROCESSING' },
      data: { status: 'FAILED', error: message },
    });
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

  const name = parsingName(upload);
  const allowed = upload.library !== null && (await canImport(prisma, upload.userId, upload.library.id));
  // Sem acesso, nada da biblioteca vai para o item que o usuário enxerga.
  let library = allowed ? upload.library : null;
  const identification = identify(name, library?.type ?? 'MIXED');
  const complete = { status: 'COMPLETED' as const, error: null, completedAt: upload.completedAt ?? new Date() };

  /** Encerra o upload na transação, somente se ele ainda está em processamento. */
  const close = async (tx: Prisma.TransactionClient, data: Prisma.UploadSessionUncheckedUpdateManyInput) => {
    const { count } = await tx.uploadSession.updateMany({
      where: { id: uploadId, status: 'PROCESSING' },
      data: { ...complete, ...data },
    });
    if (!count) throw new UploadClosedError();
  };

  const writeInbox = async (
    tx: Prisma.TransactionClient,
    reason: string | null,
    conflict?: 'DUPLICATE',
    mediaItemId?: string,
  ) => {
    const data = {
      libraryId: library?.id ?? null,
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
    await close(tx, library ? {} : { libraryId: null });
    const inbox = await tx.inboxFile.upsert({
      where: { uploadSessionId: uploadId },
      create: { ...data, uploadSessionId: uploadId },
      update: data,
    });
    await tx.auditLog.create({
      data: { action: 'upload.inbox', userId: upload.userId, targetType: 'UploadSession', targetId: uploadId },
    });
    return inbox.id;
  };
  const toInbox = async (reason: string | null) =>
    json({ inboxFileId: await prisma.$transaction((tx) => writeInbox(tx, reason)) });

  /** Repetida dentro da transação final: o acesso pode mudar durante a cópia. */
  const assertAccess = async (tx: Prisma.TransactionClient) => {
    if (!(await canImport(tx, upload.userId, upload.library!.id))) throw new AccessRevokedError();
  };

  const run = async (): Promise<Prisma.InputJsonValue> => {
    if (upload.library && !library) return toInbox(ACCESS_LOST);
    if (upload.mode !== 'AUTO') return toInbox(null);
    if (!library) return toInbox(LIBRARY_GONE);

    const metadata = (upload.metadata ?? {}) as { duplicatePolicy?: unknown };
    const skip = metadata.duplicatePolicy === 'SKIP';
    let duplicate: { mediaItemId: string; inboxFileId: string | null } | null = null;
    try {
      const result = await importIntoLibrary(prisma, guard, {
        source,
        libraryId: library.id,
        identity: identifyForImport(name, library.type),
        probe,
        checksum,
        originalFilename: path.basename(upload.fileName),
        // autoOrganize é só a política de nomes; séries são sempre agrupadas por temporada.
        organize: library.autoOrganize,
        finalize: async (tx, registration) => {
          await assertAccess(tx);
          await close(tx, {
            finalPath: null,
            metadata: json({ ...metadata, mediaItemId: registration.mediaItemId }),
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
        dedupe: async (tx, existing) => {
          await assertAccess(tx);
          const { mediaItemId } = existing;
          if (!skip) {
            const reason = 'Um arquivo com o mesmo conteúdo já existe nesta biblioteca.';
            const inboxFileId = await writeInbox(tx, reason, 'DUPLICATE', mediaItemId);
            duplicate = { mediaItemId, inboxFileId };
            return;
          }
          await close(tx, {
            finalPath: null,
            metadata: json({ ...metadata, duplicate: true, mediaItemId }),
          });
          await tx.auditLog.create({
            data: {
              action: 'upload.duplicate_skipped',
              userId: upload.userId,
              targetType: 'UploadSession',
              targetId: uploadId,
            },
          });
          duplicate = { mediaItemId, inboxFileId: null };
        },
      });
      // Já confirmado no banco e no disco: a miniatura não altera o resultado do envio.
      await queueArtwork(context, result.fileId);
      await queueMetadata(context, result.mediaItemId);
      return json({ mediaItemId: result.mediaItemId, episodeId: result.episodeId });
    } catch (error) {
      if (error instanceof AccessRevokedError) {
        library = null;
        return toInbox(ACCESS_LOST);
      }
      if (error instanceof ImportError || error instanceof LibraryMismatchError) return toInbox(error.message);
      if (!(error instanceof DuplicateError)) throw error;
      const done = duplicate as { mediaItemId: string; inboxFileId: string | null } | null;
      if (done?.inboxFileId) return json({ inboxFileId: done.inboxFileId });
      // Confirmado no banco: o temporário próprio já pode sair.
      await removeOwnSource(env.uploadsDir, uploadId);
      return json({ duplicate: true, mediaItemId: error.mediaItemId });
    }
  };

  try {
    return await run();
  } catch (error) {
    if (error instanceof UploadClosedError) return json({ skipped: 'CLOSED' });
    throw error;
  }
}
