import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  findSidecars,
  importIntoLibrary,
  json,
  LibraryMismatchError,
  registerMedia,
  enqueueAutoMetadata,
  resolveUpload,
  toPosix,
  updateOpenInbox,
  uploadFiles,
  type CatalogIdentity,
  type Registration,
} from '@nexora/catalog';
import type { Prisma } from '@nexora/database';
import {
  extractEpisodeTitle,
  moveFile,
  movieTypeFor,
  pathExists,
  probeMedia,
  videoMimeType,
  type ProbeResult,
} from '@nexora/media';
import type { Page, SessionUser } from '@nexora/shared';
import type { Request, Response } from 'express';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { can, isAdministrator, visibleLibraries } from '../core/access';
import { AuditService } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { badRequest, conflict, forbidden, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { QueueService } from '../core/queue.service';
import { DestinationService } from '../libraries/destination.service';
import { StorageService } from '../storage/storage.service';
import { fileUnavailable, sendFile } from '../stream/send-file';
import type { CommitInboxDto, InboxQueryDto, SuggestionDto } from './inbox.dto';

const inboxInclude = {
  library: { select: { name: true, access: { select: { roleId: true } } } },
  storageLocation: true,
  uploadSession: { select: { userId: true, finalPath: true, checksum: true, metadata: true } },
} satisfies Prisma.InboxFileInclude;

type InboxRow = Prisma.InboxFileGetPayload<{ include: typeof inboxInclude }>;

const fileNameOf = (row: InboxRow) => row.originalFilename ?? row.relativePath.split('/').pop()!;
const isOpen = (row: { status: string }) => row.status !== 'IMPORTED' && row.status !== 'IGNORED';
const closed = () => conflict('INBOX_CLOSED', 'Este item já foi concluído.');

/** Corrigir a sugestão e reanalisar: o dono do upload ou um editor. */
function canEdit(row: InboxRow, user: SessionUser): boolean {
  const owner = row.uploadSession?.userId === user.id && can(user, 'media.upload');
  return owner || can(user, 'media.edit_metadata');
}

/** Importar, ignorar e restaurar: exige edição; upload alheio, só Administrator. */
function mayDecide(row: InboxRow, user: SessionUser): boolean {
  if (isAdministrator(user)) return true;
  const foreign = row.uploadSessionId !== null && row.uploadSession?.userId !== user.id;
  return !foreign && can(user, 'media.edit_metadata');
}

/** O que a API aceitaria agora, incluindo o acesso à biblioteca do item. */
const canDecide = (row: InboxRow, user: SessionUser) =>
  mayDecide(row, user) &&
  (isAdministrator(user) || !row.libraryId || !!row.library?.access.some((a) => a.roleId === user.role.id));

@Injectable()
export class InboxService {
  private readonly busy = new Set<string>();
  private readonly logger = new Logger(InboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly destinations: DestinationService,
  ) {}

  /** Uploads: só o dono ou o Administrator. Arquivos do armazenamento: editores com acesso. */
  private visible(user: SessionUser): Prisma.InboxFileWhereInput {
    if (isAdministrator(user)) return {};
    const own: Prisma.InboxFileWhereInput = { uploadSession: { userId: user.id } };
    if (!can(user, 'media.edit_metadata')) return own;
    return {
      OR: [own, { uploadSessionId: null, OR: [{ libraryId: null }, { library: visibleLibraries(user) }] }],
    };
  }

  private async find(id: string, user: SessionUser): Promise<InboxRow> {
    const row = await this.prisma.inboxFile.findFirst({
      where: { id, ...this.visible(user) },
      include: inboxInclude,
    });
    if (!row) throw notFound('Item não encontrado na caixa de entrada.');
    return row;
  }

  private assertCanEdit(row: InboxRow, user: SessionUser): void {
    if (!canEdit(row, user)) throw forbidden();
  }

  /** O acesso à biblioteca é checado à parte, por responder 404. */
  private assertCanDecide(row: InboxRow, user: SessionUser): void {
    if (!mayDecide(row, user)) throw forbidden();
  }

  private async sourcePath(row: InboxRow): Promise<string | null> {
    try {
      if (row.storageLocation) {
        return await this.storage.guard.resolveInside(row.storageLocation.path, row.relativePath);
      }
      const final = row.uploadSession?.finalPath;
      return final ? resolveUpload(this.env.uploadsDir, final) : null;
    } catch {
      return null;
    }
  }

  private async toDto(row: InboxRow, user: SessionUser) {
    const source = isOpen(row) ? await this.sourcePath(row) : null;
    const suggestion = row.suggestion as Record<string, unknown> | null;
    if (suggestion) delete suggestion.userEdits;
    return {
      id: row.id,
      fileName: fileNameOf(row),
      relativePath: row.relativePath,
      bytes: Number(row.bytes),
      status: row.status,
      canEdit: canEdit(row, user),
      canDecide: canDecide(row, user),
      canRestore: row.status === 'IGNORED' && canDecide(row, user),
      source: row.uploadSessionId ? ('UPLOAD' as const) : ('STORAGE' as const),
      libraryId: row.libraryId,
      libraryName: row.library?.name ?? null,
      uploadSessionId: row.uploadSessionId,
      mediaItemId: row.mediaItemId,
      probeAvailable: row.probe !== null,
      previewAvailable: source !== null && (await pathExists(source)),
      suggestion,
      error: row.error,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(query: InboxQueryDto, user: SessionUser): Promise<Page<Awaited<ReturnType<InboxService['get']>>>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 30;
    const where: Prisma.InboxFileWhereInput = {
      AND: [this.visible(user)],
      libraryId: query.libraryId,
      status: query.status ?? { notIn: ['IGNORED', 'IMPORTED'] },
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.inboxFile.count({ where }),
      this.prisma.inboxFile.findMany({
        where,
        include: inboxInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    const items = await Promise.all(rows.map((row) => this.toDto(row, user)));
    return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
  }

  async get(id: string, user: SessionUser) {
    return this.toDto(await this.find(id, user), user);
  }

  private async accessibleLibrary(id: string, user: SessionUser) {
    const library = await this.prisma.library.findFirst({ where: { id, ...visibleLibraries(user) } });
    if (!library) throw notFound('Biblioteca não encontrada.');
    return library;
  }

  async update(id: string, edits: SuggestionDto, user: SessionUser) {
    const row = await this.find(id, user);
    this.assertCanEdit(row, user);
    if (!isOpen(row)) throw closed();
    const { libraryId, ...fields } = edits;
    if (libraryId) await this.accessibleLibrary(libraryId, user);
    const current = (row.suggestion ?? {}) as Record<string, unknown>;
    const defined = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    const updated = await updateOpenInbox(this.prisma, id, {
      libraryId: libraryId ?? row.libraryId,
      status: 'NEEDS_REVIEW',
      suggestion: json({
        ...current,
        ...defined,
        userEdits: { ...(current.userEdits as object | undefined), ...defined },
      }),
    });
    if (!updated) throw closed();
    return this.get(id, user);
  }

  async reprocess(id: string, user: SessionUser) {
    const row = await this.find(id, user);
    this.assertCanEdit(row, user);
    if (!isOpen(row)) throw closed();
    const { job } = await this.queue.enqueue({ type: 'PROBE', targetId: id, payload: { inboxFileId: id } });
    return { jobId: job.id, status: job.status };
  }

  /** A visibilidade é checada antes da trava: quem não vê o item recebe 404, nunca 409. */
  private async exclusive<T>(id: string, user: SessionUser, run: () => Promise<T>): Promise<T> {
    await this.find(id, user);
    if (this.busy.has(id)) throw conflict('INBOX_BUSY', 'Este item já está sendo processado.');
    this.busy.add(id);
    try {
      return await run();
    } finally {
      this.busy.delete(id);
    }
  }

  /** Lixeira lógica: nada é excluído definitivamente. */
  ignore(id: string, user: SessionUser): Promise<void> {
    return this.exclusive(id, user, async () => {
      const row = await this.find(id, user);
      this.assertCanDecide(row, user);
      if (row.libraryId) await this.accessibleLibrary(row.libraryId, user);
      if (row.status === 'IMPORTED') throw conflict('INBOX_CLOSED', 'Este item já foi importado.');
      if (row.status === 'IGNORED') return;
      if (row.uploadSessionId && row.uploadSession?.finalPath) {
        const source = resolveUpload(this.env.uploadsDir, row.uploadSession.finalPath);
        if (await pathExists(source)) {
          await this.moveUpload(row.uploadSessionId, source, uploadFiles.trash(row.uploadSessionId));
        }
      }
      const updated = await updateOpenInbox(this.prisma, id, {
        status: 'IGNORED',
        trashedAt: row.uploadSessionId ? new Date() : null,
      });
      if (!updated) throw closed();
      await this.audit.record({ action: 'inbox.ignored', userId: user.id, targetType: 'InboxFile', targetId: id });
    });
  }

  private async moveUpload(uploadSessionId: string, source: string, target: string): Promise<void> {
    const moved = await moveFile(source, resolveUpload(this.env.uploadsDir, target));
    await this.prisma.uploadSession.update({
      where: { id: uploadSessionId },
      data: { finalPath: toPosix(path.relative(this.env.uploadsDir, moved)) },
    });
  }

  /** Reabre um item ignorado, devolvendo o upload para .incoming. */
  restore(id: string, user: SessionUser) {
    return this.exclusive(id, user, async () => {
      const row = await this.find(id, user);
      this.assertCanDecide(row, user);
      if (row.libraryId) await this.accessibleLibrary(row.libraryId, user);
      const notIgnored = () => conflict('INBOX_NOT_IGNORED', 'Este item não está ignorado.');
      if (row.status !== 'IGNORED') throw notIgnored();

      const source = await this.sourcePath(row);
      if (!source || !(await pathExists(source))) throw fileUnavailable(409);
      if (row.uploadSessionId && row.uploadSession?.finalPath?.startsWith('.trash/')) {
        await this.moveUpload(row.uploadSessionId, source, uploadFiles.incoming(row.uploadSessionId));
      }
      const { count } = await this.prisma.inboxFile.updateMany({
        where: { id, status: 'IGNORED' },
        data: { status: row.suggestion ? 'NEEDS_REVIEW' : 'NEW', trashedAt: null },
      });
      if (!count) throw notIgnored();
      await this.audit.record({ action: 'inbox.restored', userId: user.id, targetType: 'InboxFile', targetId: id });
      return this.get(id, user);
    });
  }

  private async imported(row: InboxRow, user: SessionUser) {
    const item = await this.prisma.mediaItem.findUniqueOrThrow({ where: { id: row.mediaItemId! } });
    const suggestion = row.suggestion as { committedEpisodeId?: string } | null;
    return {
      mediaItemId: item.id,
      mediaType: item.type,
      episodeId: suggestion?.committedEpisodeId ?? null,
      inboxFile: await this.get(row.id, user),
    };
  }

  commit(id: string, input: CommitInboxDto, user: SessionUser) {
    return this.exclusive(id, user, async () => {
      const row = await this.find(id, user);
      this.assertCanDecide(row, user);
      if (row.status === 'IMPORTED' && row.mediaItemId) {
        if (row.libraryId) await this.accessibleLibrary(row.libraryId, user);
        return this.imported(row, user);
      }
      if (row.status === 'IGNORED') throw conflict('INBOX_CLOSED', 'Este item foi ignorado.');

      const library = await this.accessibleLibrary(input.libraryId, user);
      const fileName = fileNameOf(row);
      const identity = this.identity(input, library.type, fileName, row);
      const source = await this.sourcePath(row);
      if (!source || !(await pathExists(source))) throw fileUnavailable(409);
      const probe =
        (row.probe as unknown as ProbeResult | null) ??
        (await probeMedia(source, { ffprobePath: this.env.ffprobePath, fileName }));
      const organize = input.organize ?? Boolean(row.uploadSessionId);

      const finalize = async (tx: Prisma.TransactionClient, result: Registration) => {
        // Se outro processo encerrou o item, desfaz a transação (e o arquivo colocado).
        const updated = await updateOpenInbox(tx, id, {
          status: 'IMPORTED',
          libraryId: library.id,
          mediaItemId: result.mediaItemId,
          error: null,
          suggestion: json({ ...(row.suggestion as object | null), committedEpisodeId: result.episodeId }),
        });
        if (!updated) throw closed();
        if (row.uploadSessionId) {
          await tx.uploadSession.update({
            where: { id: row.uploadSessionId },
            data: { finalPath: null, libraryId: library.id },
          });
        }
      };

      const inPlace = !organize && (await this.isInsideLibrary(row, library.id));
      if (!inPlace) await this.destinations.ensureFolder(library.id);
      const register = async (): Promise<Registration> => {
        if (inPlace) {
          const location = row.storageLocation!;
          const info = await stat(source);
          const sidecars = await findSidecars(source);
          return this.prisma.$transaction(async (tx) => {
            const registration = await registerMedia(tx, library.id, identity, {
              storageLocationId: location.id,
              relativePath: row.relativePath,
              bytes: info.size,
              modifiedAt: info.mtime,
              probe,
              originalFilename: fileName,
              versionLabel: input.versionLabel,
              subtitles: sidecars.map((s) => ({
                externalPath: toPosix(path.relative(location.path, s.absolutePath)),
                format: s.format,
                language: s.language,
              })),
            });
            await finalize(tx, registration);
            return registration;
          });
        }
        return importIntoLibrary(this.prisma, this.storage.guard, {
          source,
          libraryId: library.id,
          identity,
          probe,
          originalFilename: fileName,
          organize,
          keepOriginalName: input.keepOriginalName,
          checksum: row.uploadSession?.checksum,
          versionLabel: input.versionLabel,
          finalize,
        });
      };
      const result = await register().catch((error: unknown) => {
        if (error instanceof LibraryMismatchError) throw conflict('FILE_IN_OTHER_LIBRARY', error.message);
        throw error;
      });
      await this.audit.record({
        action: 'inbox.committed',
        userId: user.id,
        targetType: 'MediaItem',
        targetId: result.mediaItemId,
      });
      // A importação já foi confirmada: sem fila, a miniatura fica para o próximo scan.
      await this.queue
        .enqueue({ type: 'THUMBNAIL', targetId: result.fileId, payload: { fileId: result.fileId, force: false } })
        .catch((error: unknown) =>
          this.logger.warn(`Miniatura não enfileirada (${result.fileId}): ${(error as Error).message}`),
        );
      await enqueueAutoMetadata(this.prisma, this.queue.metadata, result.mediaItemId).catch((error: unknown) =>
        this.logger.warn(`Informações não enfileiradas (${result.mediaItemId}): ${(error as Error).message}`),
      );
      return {
        mediaItemId: result.mediaItemId,
        mediaType: result.mediaType,
        episodeId: result.episodeId,
        inboxFile: await this.get(id, user),
      };
    });
  }

  private identity(
    input: CommitInboxDto,
    libraryType: Parameters<typeof movieTypeFor>[0],
    fileName: string,
    row: InboxRow,
  ): CatalogIdentity {
    const suggested = (row.suggestion as { type?: string } | null)?.type;
    const type =
      input.type ??
      (libraryType === 'SERIES' || libraryType === 'ANIME'
        ? 'SERIES'
        : libraryType === 'MOVIE'
          ? 'MOVIE'
          : suggested === 'SERIES'
            ? 'SERIES'
            : 'MOVIE');
    const common = {
      title: input.title,
      year: input.year ?? null,
      originalTitle: input.originalTitle || null,
      overview: input.overview || null,
    };
    if (type === 'MOVIE') {
      if (libraryType === 'SERIES' || libraryType === 'ANIME') {
        throw badRequest('INVALID_TYPE', 'Uma biblioteca de séries não aceita filmes.');
      }
      return { kind: 'movie', mediaType: movieTypeFor(libraryType), ...common };
    }
    if (libraryType === 'MOVIE') {
      throw badRequest('INVALID_TYPE', 'Uma biblioteca de filmes não aceita episódios.');
    }
    if (input.seasonNumber === undefined || input.episodeNumber === undefined) {
      throw badRequest('EPISODE_REQUIRED', 'Informe a temporada e o número do episódio.');
    }
    return {
      kind: 'episode',
      ...common,
      season: input.seasonNumber,
      episode: input.episodeNumber,
      absoluteNumber: input.absoluteNumber ?? null,
      episodeTitle: extractEpisodeTitle(fileName),
    };
  }

  private async isInsideLibrary(row: InboxRow, libraryId: string): Promise<boolean> {
    if (!row.storageLocationId) return false;
    const folders = await this.prisma.libraryFolder.findMany({
      where: { libraryId, storageLocationId: row.storageLocationId },
    });
    return folders.some((f) => !f.relativePath || row.relativePath.startsWith(`${f.relativePath}/`));
  }

  async stream(id: string, user: SessionUser, request: Request, response: Response): Promise<void> {
    const row = await this.find(id, user);
    const source = isOpen(row) ? await this.sourcePath(row) : null;
    if (!source) throw fileUnavailable(409);
    const name = fileNameOf(row);
    await sendFile(request, response, source, name, videoMimeType(name));
  }
}
