import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { ensureUploadDirs, resolveUpload, uploadFiles } from '@nexora/catalog';
import type { InboxStatus, Prisma, UploadSession } from '@nexora/database';
import { isVideoFile, parseByteCount, parseUploadMetadata } from '@nexora/media';
import { DUPLICATE_POLICIES, type Page, type SessionUser } from '@nexora/shared';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { open, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { can, isAdministrator, visibleLibraries } from '../core/access';
import { AuditService } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { AppError, badRequest, conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import { DestinationService } from '../libraries/destination.service';

const SPACE_CHECK_BLOCK = 8 * 1024 * 1024;
const IDLE_TIMEOUT_MS = 120_000;

const uploadInclude = {
  library: { select: { name: true } },
  inboxFile: { select: { id: true, mediaItemId: true, error: true, status: true } },
} satisfies Prisma.UploadSessionInclude;

type UploadRow = Prisma.UploadSessionGetPayload<{ include: typeof uploadInclude }>;

export interface UploadDto {
  id: string;
  /** O usuário autenticado é o dono: só ele retoma, cancela ou reprocessa. */
  owned: boolean;
  fileName: string;
  sizeBytes: number;
  receivedBytes: number;
  status: string;
  progressPercent: number;
  mimeType: string | null;
  libraryId: string | null;
  libraryName: string | null;
  mode: 'auto' | 'inbox';
  /** O worker descartou o envio por já existir o mesmo conteúdo (política SKIP). */
  duplicate: boolean;
  processing: {
    inboxFileId: string | null;
    inboxStatus: InboxStatus | null;
    mediaItemId: string | null;
    error: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

function toDto(row: UploadRow, user: SessionUser): UploadDto {
  const metadata = row.metadata as { mediaItemId?: string; duplicate?: unknown } | null;
  const inboxFileId = row.inboxFile?.id ?? null;
  const mediaItemId = row.inboxFile?.mediaItemId ?? metadata?.mediaItemId ?? null;
  const error = row.error ?? row.inboxFile?.error ?? null;
  const total = Number(row.totalBytes);
  return {
    id: row.id,
    owned: row.userId === user.id,
    fileName: row.fileName,
    sizeBytes: total,
    receivedBytes: Number(row.receivedBytes),
    status: row.status,
    progressPercent: Math.floor((Number(row.receivedBytes) / total) * 100),
    mimeType: row.mimeType,
    libraryId: row.libraryId,
    libraryName: row.library?.name ?? null,
    mode: row.mode === 'AUTO' ? 'auto' : 'inbox',
    duplicate: metadata?.duplicate === true,
    processing:
      inboxFileId || mediaItemId || error
        ? { inboxFileId, inboxStatus: row.inboxFile?.status ?? null, mediaItemId, error }
        : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

const insufficient = () =>
  new AppError(507, 'INSUFFICIENT_STORAGE', 'Espaço insuficiente no servidor para este upload.');

const sizeOf = (file: string) =>
  stat(file).then(
    (info) => info.size,
    () => null,
  );

@Injectable()
export class UploadsService implements OnModuleInit {
  /** Uma escrita por upload. Vale para uma única instância da API. */
  private readonly locks = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly destinations: DestinationService,
  ) {}

  onModuleInit(): Promise<void> {
    return ensureUploadDirs(this.env.uploadsDir);
  }

  get maxBytes(): number {
    return this.env.maxUploadBytes;
  }

  private file(relative: string): string {
    return resolveUpload(this.env.uploadsDir, relative);
  }

  private async freeBytes(): Promise<number> {
    const space = await statfs(this.env.uploadsDir);
    return space.bavail * space.bsize;
  }

  /** Falha se gravar `bytes` consumiria a reserva de espaço livre. */
  private async assertSpace(bytes: number): Promise<void> {
    if ((await this.freeBytes()) < bytes + this.env.uploadReserveBytes) throw insufficient();
  }

  /** Quanto cada pessoa pode enviar por dia. Envios cancelados ou que falharam não contam. */
  private async assertDailyLimit(bytes: number, user: SessionUser): Promise<void> {
    const limit = this.env.userDailyUploadBytes;
    if (!limit || isAdministrator(user)) return;
    const { _sum } = await this.prisma.uploadSession.aggregate({
      _sum: { totalBytes: true },
      where: {
        userId: user.id,
        status: { notIn: ['CANCELLED', 'FAILED'] },
        createdAt: { gt: new Date(Date.now() - 86_400_000) },
      },
    });
    if (Number(_sum.totalBytes ?? 0n) + bytes > limit) {
      throw new AppError(429, 'UPLOAD_LIMIT_REACHED', 'Você atingiu o limite de envio das últimas 24 horas.');
    }
  }

  private async withLock<T>(id: string, run: () => Promise<T>): Promise<T> {
    if (this.locks.has(id)) {
      throw new AppError(423, 'UPLOAD_LOCKED', 'Este upload já está recebendo dados. Tente em instantes.');
    }
    this.locks.add(id);
    try {
      return await run();
    } finally {
      this.locks.delete(id);
    }
  }

  private async find(id: string, user: SessionUser, ownerOnly = false): Promise<UploadRow> {
    const upload = await this.prisma.uploadSession.findUnique({ where: { id }, include: uploadInclude });
    const allowed = upload && (upload.userId === user.id || (!ownerOnly && can(user, 'admin.overview')));
    if (!allowed) throw notFound('Upload não encontrado.');
    return upload;
  }

  async create(headers: Request['headers'], user: SessionUser): Promise<string> {
    const length = parseByteCount(headers['upload-length']);
    if (!length) throw badRequest('INVALID_UPLOAD_LENGTH', 'Upload-Length deve ser um inteiro maior que zero.');
    if (length > this.env.maxUploadBytes) {
      throw new AppError(413, 'UPLOAD_TOO_LARGE', 'O arquivo excede o tamanho máximo permitido.');
    }
    const raw = headers['upload-metadata'];
    const metadata = parseUploadMetadata(Array.isArray(raw) ? raw.join(',') : raw);
    if (!metadata) throw badRequest('INVALID_METADATA', 'Upload-Metadata inválido.');

    const { filename = '', filetype, relativePath, fingerprint } = metadata;
    let libraryId = metadata.libraryId || undefined;
    if (
      !filename.trim() ||
      Buffer.byteLength(filename) > 255 ||
      /[\\/\u0000-\u001f\u007f]/.test(filename)
    ) {
      throw badRequest('INVALID_FILE_NAME', 'Nome de arquivo inválido.');
    }
    if (!isVideoFile(filename)) {
      throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Formato de vídeo não suportado.');
    }
    if (relativePath && /[\u0000-\u001f]/.test(relativePath)) {
      throw badRequest('INVALID_METADATA', 'relativePath inválido.');
    }
    let mode = metadata.mode || undefined;
    if (mode && mode !== 'auto' && mode !== 'inbox') {
      throw badRequest('INVALID_METADATA', 'mode deve ser auto ou inbox.');
    }
    const duplicatePolicy = metadata.duplicatePolicy || user.preferences.duplicatePolicy;
    if (!(DUPLICATE_POLICIES as readonly string[]).includes(duplicatePolicy)) {
      throw badRequest('INVALID_METADATA', 'duplicatePolicy deve ser REVIEW ou SKIP.');
    }
    if (libraryId) {
      // Destino explícito: recusado sem acesso, nunca trocado por outro.
      if (!(await this.canReach(libraryId, user))) throw notFound('Biblioteca não encontrada.');
      mode ??= 'auto';
    } else if (mode !== 'inbox') {
      libraryId = await this.defaultDestination(user);
      if (!libraryId && mode === 'auto') {
        throw badRequest('LIBRARY_REQUIRED', 'Nenhuma biblioteca autorizada para o modo automático.');
      }
      mode = libraryId ? 'auto' : 'inbox';
    }
    await this.assertDailyLimit(length, user);
    await this.assertSpace(length);
    if (libraryId && mode === 'auto') await this.destinations.prepare(libraryId, length);

    const id = randomUUID();
    await writeFile(this.file(uploadFiles.partial(id)), '', { flag: 'wx' });
    try {
      await this.prisma.uploadSession.create({
        data: {
          id,
          userId: user.id,
          libraryId: libraryId ?? null,
          fileName: filename,
          tempPath: uploadFiles.partial(id),
          totalBytes: BigInt(length),
          mode: mode === 'auto' ? 'AUTO' : 'INBOX',
          mimeType: filetype?.slice(0, 100) || null,
          relativePath: relativePath || null,
          metadata: { duplicatePolicy, ...(fingerprint ? { fingerprint: fingerprint.slice(0, 300) } : {}) },
          expiresAt: this.expiry(),
        },
      });
    } catch (error) {
      await rm(this.file(uploadFiles.partial(id)), { force: true });
      throw error;
    }
    return id;
  }

  private async canReach(libraryId: string, user: SessionUser): Promise<boolean> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(libraryId)) return false;
    return Boolean(await this.prisma.library.findFirst({ where: { id: libraryId, ...visibleLibraries(user) } }));
  }

  /** Padrão do usuário, se ainda autorizado; senão a biblioteca de sistema. */
  private async defaultDestination(user: SessionUser): Promise<string | undefined> {
    const preferred = user.preferences.defaultLibraryId;
    if (preferred && (await this.canReach(preferred, user))) return preferred;
    const system = await this.destinations.systemLibraryId();
    return system && (await this.canReach(system, user)) ? system : undefined;
  }

  /** Um envio retomado só continua enquanto o dono puder ver o destino. */
  private async assertDestination(upload: UploadRow, user: SessionUser): Promise<void> {
    if (upload.libraryId && !(await this.canReach(upload.libraryId, user))) {
      throw notFound('Biblioteca não encontrada.');
    }
  }

  private expiry(): Date {
    return new Date(Date.now() + this.env.uploadExpiryDays * 86_400_000);
  }

  /** O tamanho do arquivo é a verdade sobre o offset; o banco é reconciliado aqui. */
  private async offsetOf(upload: UploadRow): Promise<number> {
    const total = Number(upload.totalBytes);
    if (upload.status === 'CANCELLED') throw notFound('Upload cancelado.');
    if (upload.status !== 'PENDING' && upload.status !== 'UPLOADING') return total;
    if (upload.expiresAt.getTime() < Date.now()) throw notFound('Upload expirado.');

    const size = await sizeOf(this.file(uploadFiles.partial(upload.id)));
    if (size === null) {
      // Queda entre o rename e a gravação no banco: conclui agora.
      if ((await sizeOf(this.file(uploadFiles.incoming(upload.id)))) === total) {
        await this.finalize(upload);
        return total;
      }
      throw notFound('Os dados deste upload não existem mais.');
    }
    if (BigInt(size) !== upload.receivedBytes) {
      await this.prisma.uploadSession.update({
        where: { id: upload.id },
        data: { receivedBytes: BigInt(size) },
      });
    }
    return size;
  }

  async head(id: string, user: SessionUser): Promise<{ offset: number; length: number }> {
    const upload = await this.find(id, user);
    if (upload.userId === user.id) await this.assertDestination(upload, user);
    // Durante um PATCH o arquivo está mudando: lê sem reconciliar.
    const offset = this.locks.has(id)
      ? ((await sizeOf(this.file(uploadFiles.partial(id)))) ?? Number(upload.totalBytes))
      : await this.withLock(id, () => this.offsetOf(upload));
    return { offset, length: Number(upload.totalBytes) };
  }

  async append(id: string, user: SessionUser, request: Request, response: Response): Promise<number> {
    const type = request.headers['content-type']?.split(';')[0]?.trim();
    if (type !== 'application/offset+octet-stream') {
      throw new AppError(415, 'INVALID_CONTENT_TYPE', 'Content-Type deve ser application/offset+octet-stream.');
    }
    const offset = parseByteCount(request.headers['upload-offset']);
    if (offset === null) throw badRequest('INVALID_UPLOAD_OFFSET', 'Upload-Offset inválido.');
    const announced = parseByteCount(request.headers['content-length']);
    if (request.headers['transfer-encoding'] !== undefined || !announced) {
      throw new AppError(411, 'LENGTH_REQUIRED', 'Envie Content-Length maior que zero (sem chunked).');
    }

    return this.withLock(id, async () => {
      const upload = await this.find(id, user, true);
      await this.assertDestination(upload, user);
      const total = Number(upload.totalBytes);
      const current = await this.offsetOf(upload);
      if (offset !== current) {
        response.setHeader('Upload-Offset', current);
        throw conflict('UPLOAD_OFFSET_MISMATCH', 'Upload-Offset diferente do offset atual.');
      }
      if (current === total) return total;

      if (current + announced > total) {
        throw new AppError(413, 'UPLOAD_EXCEEDS_LENGTH', 'Os dados excedem o Upload-Length.');
      }
      // Todo o restante do upload precisa caber, não só este bloco.
      await this.assertSpace(total - current);
      // Renova o prazo antes de gravar: a limpeza do worker não expira um envio em andamento.
      await this.prisma.uploadSession.update({ where: { id }, data: { expiresAt: this.expiry() } });

      const received = await this.receive(upload, request, current, current + announced);
      if (received === total) await this.finalize(upload);
      return received;
    });
  }

  private async receive(upload: UploadRow, request: Request, start: number, end: number): Promise<number> {
    const total = Number(upload.totalBytes);
    const partial = this.file(uploadFiles.partial(upload.id));
    const handle = await open(partial, 'r+');
    let position = start;
    let checkedUntil = start;
    let aborted = false;
    request.setTimeout(IDLE_TIMEOUT_MS, () => request.destroy());
    try {
      // destroyOnReturn=false permite responder o erro sem derrubar o socket antes.
      for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
        if (position + chunk.length > total) {
          throw new AppError(413, 'UPLOAD_EXCEEDS_LENGTH', 'Os dados excedem o Upload-Length.');
        }
        // Outros processos consomem o mesmo disco: confere de novo a cada bloco, antes de gravar.
        if (position + chunk.length > checkedUntil) {
          const next = Math.max(chunk.length, Math.min(SPACE_CHECK_BLOCK, end - position));
          await this.assertSpace(next);
          checkedUntil = position + next;
        }
        let written = 0;
        while (written < chunk.length) {
          const result = await handle.write(chunk, written, chunk.length - written, position);
          written += result.bytesWritten;
          position += result.bytesWritten;
        }
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      if ((error as NodeJS.ErrnoException).code === 'ENOSPC') throw insufficient();
      // Conexão interrompida: mantém o que foi gravado para retomar.
      if (!request.destroyed && !request.aborted) throw error;
      aborted = true;
    } finally {
      await handle.sync().catch(() => undefined);
      await handle.close();
      const size = (await sizeOf(partial)) ?? start;
      await this.prisma.uploadSession.update({
        where: { id: upload.id },
        data: { receivedBytes: BigInt(size), status: 'UPLOADING', expiresAt: this.expiry() },
      });
    }
    return aborted ? ((await sizeOf(partial)) ?? start) : position;
  }

  private async finalize(upload: UploadSession): Promise<void> {
    const { id } = upload;
    const incoming = this.file(uploadFiles.incoming(id));
    if ((await sizeOf(incoming)) === null) await rename(this.file(uploadFiles.partial(id)), incoming);
    if ((await sizeOf(incoming)) !== Number(upload.totalBytes)) {
      throw new AppError(500, 'UPLOAD_CORRUPTED', 'O tamanho final do arquivo não confere.');
    }
    await this.prisma.uploadSession.update({
      where: { id },
      data: {
        status: 'PROCESSING',
        finalPath: uploadFiles.incoming(id),
        receivedBytes: upload.totalBytes,
        completedAt: new Date(),
        error: null,
      },
    });
    await this.audit.record({
      action: 'upload.received',
      userId: upload.userId,
      targetType: 'UploadSession',
      targetId: id,
    });
    try {
      await this.queue.enqueue({ type: 'IMPORT', targetId: id, payload: { uploadId: id } });
    } catch {
      // Os bytes foram recebidos; o processamento pode ser repetido depois.
      await this.prisma.uploadSession.update({
        where: { id },
        data: { status: 'FAILED', error: 'Fila de processamento indisponível. Use "Tentar novamente".' },
      });
    }
  }

  async terminate(id: string, user: SessionUser): Promise<void> {
    await this.withLock(id, async () => {
      const upload = await this.find(id, user, true);
      if (upload.status === 'CANCELLED') return;
      if (upload.status === 'COMPLETED' || upload.status === 'PROCESSING') {
        throw conflict('UPLOAD_NOT_CANCELLABLE', 'O upload já foi recebido e não pode ser cancelado.');
      }
      await rm(this.file(uploadFiles.partial(id)), { force: true });
      await rm(this.file(uploadFiles.incoming(id)), { force: true });
      await this.prisma.uploadSession.update({
        where: { id },
        data: { status: 'CANCELLED', finalPath: null },
      });
      await this.audit.record({
        action: 'upload.cancelled',
        userId: user.id,
        targetType: 'UploadSession',
        targetId: id,
      });
    });
  }

  async reprocess(id: string, user: SessionUser): Promise<UploadDto> {
    const upload = await this.find(id, user, true);
    await this.assertDestination(upload, user);
    const retryable = upload.status === 'FAILED' || upload.status === 'PROCESSING';
    if (!retryable || !upload.finalPath || (await sizeOf(this.file(upload.finalPath))) === null) {
      throw conflict('UPLOAD_NOT_REPROCESSABLE', 'Este upload não pode ser reprocessado.');
    }
    await this.prisma.uploadSession.update({ where: { id }, data: { status: 'PROCESSING', error: null } });
    try {
      await this.queue.enqueue({ type: 'IMPORT', targetId: id, payload: { uploadId: id } });
    } catch (error) {
      await this.prisma.uploadSession.update({
        where: { id },
        data: { status: 'FAILED', error: 'Fila de processamento indisponível.' },
      });
      throw error;
    }
    return this.get(id, user);
  }

  async get(id: string, user: SessionUser): Promise<UploadDto> {
    return toDto(await this.find(id, user), user);
  }

  async list(
    user: SessionUser,
    page: number,
    limit: number,
    status?: UploadSession['status'],
  ): Promise<Page<UploadDto>> {
    const where: Prisma.UploadSessionWhereInput = {
      ...(can(user, 'admin.overview') ? {} : { userId: user.id }),
      status,
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.uploadSession.count({ where }),
      this.prisma.uploadSession.findMany({
        where,
        include: uploadInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { items: rows.map((row) => toDto(row, user)), page, limit, total, totalPages: Math.ceil(total / limit) };
  }
}
