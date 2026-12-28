import { Injectable } from '@nestjs/common';
import { lockCatalog } from '@nexora/catalog';
import type { Prisma } from '@nexora/database';
import {
  ADMINISTRATOR_ROLE,
  type LibraryDto,
  type MediaCard,
  type Page,
  type SessionUser,
} from '@nexora/shared';
import { CardsService } from '../catalog/cards.service';
import { isAdministrator, visibleItems, visibleLibraries } from '../core/access';
import { AuditService } from '../core/audit.service';
import { badRequest, conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { StorageService, type PlannedFolder } from '../storage/storage.service';
import type {
  BatchMetadataDto,
  CreateLibraryDto,
  ItemsQueryDto,
  LibraryFolderInput,
  MoveMediaDto,
  UpdateLibraryDto,
} from './library.dto';
import { assertNoOverlap, assertRolesExist, insertLibrary, uniqueFolders, type FolderRecord } from './library.writer';
import { libraryInclude, toLibraryDto } from './mappers';

const libraryNotFound = () => notFound('Biblioteca não encontrada.');
const systemProtected = () =>
  conflict(
    'LIBRARY_PROTECTED',
    'A biblioteca de sistema não pode ser excluída, renomeada ou ter o tipo e as pastas alterados.',
  );

/** Mesma regra da caixa de entrada: séries e filmes não se misturam em bibliotecas especializadas. */
function assertAccepts(libraryType: string, items: { type: string }[]): void {
  const onlySeries = libraryType === 'SERIES' || libraryType === 'ANIME';
  const rejected = items.some((item) =>
    onlySeries ? item.type !== 'SERIES' : libraryType === 'MOVIE' && item.type === 'SERIES',
  );
  if (rejected) {
    throw conflict('LIBRARY_TYPE_MISMATCH', 'A biblioteca de destino não aceita o tipo de uma das obras.');
  }
}

@Injectable()
export class LibrariesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly cards: CardsService,
  ) {}

  async list(user: SessionUser): Promise<LibraryDto[]> {
    const libraries = await this.prisma.library.findMany({
      where: visibleLibraries(user),
      include: libraryInclude,
      orderBy: { name: 'asc' },
    });
    return libraries.map((library) => toLibraryDto(library, user));
  }

  /** Bibliotecas sem acesso respondem 404 para não revelar que existem. */
  async get(id: string, user: SessionUser): Promise<LibraryDto> {
    const library = await this.prisma.library.findFirst({
      where: { id, ...visibleLibraries(user) },
      include: libraryInclude,
    });
    if (!library) throw libraryNotFound();
    return toLibraryDto(library, user);
  }

  async create(input: CreateLibraryDto, user: SessionUser, ip?: string): Promise<LibraryDto> {
    const { folders, roleIds, ...data } = input;
    const planned = await this.planFolders(folders ?? []);
    const roles = await this.accessRoles(roleIds, user);
    const { id } = await this.withFolders(planned, (tx) => insertLibrary(tx, data, planned.records, roles));
    await this.audit.record({
      action: 'library.created',
      userId: user.id,
      ip,
      targetType: 'Library',
      targetId: id,
      details: { name: data.name },
    });
    return this.get(id, user);
  }

  async update(id: string, input: UpdateLibraryDto, user: SessionUser, ip?: string): Promise<LibraryDto> {
    const current = await this.prisma.library.findFirst({
      where: { id, ...visibleLibraries(user) },
      include: libraryInclude,
    });
    if (!current) throw libraryNotFound();
    const { folders, roleIds, ...data } = input;
    // O formulário reenvia os valores atuais: só a mudança é recusada.
    const renamed = (data.name ?? current.name) !== current.name || (data.type ?? current.type) !== current.type;
    if (current.isSystem && renamed) throw systemProtected();
    const planned = folders ? await this.planFolders(folders) : null;
    const prepared = planned?.records;
    const keys = (list: FolderRecord[]) =>
      uniqueFolders(list)
        .map((f) => `${f.storageLocationId}:${f.relativePath}`)
        .sort()
        .join('\n');
    if (current.isSystem && prepared && keys(prepared) !== keys(current.folders)) throw systemProtected();
    const roles = roleIds ? await this.accessRoles(roleIds, user) : null;

    await this.withFolders(planned, async (tx) => {
      if (prepared && !current.isSystem) await assertNoOverlap(tx, prepared, id, current.folders);
      // Sempre toca a biblioteca para atualizar updatedAt.
      await tx.library.update({ where: { id }, data: { ...data, updatedAt: new Date() } });
      if (prepared && !current.isSystem) {
        await tx.libraryFolder.deleteMany({ where: { libraryId: id } });
        await tx.libraryFolder.createMany({
          data: uniqueFolders(prepared).map((folder) => ({ ...folder, libraryId: id })),
        });
      }
      if (roles) {
        await assertRolesExist(tx, roles);
        await tx.libraryAccess.deleteMany({ where: { libraryId: id } });
        await tx.libraryAccess.createMany({ data: roles.map((roleId) => ({ roleId, libraryId: id })) });
      }
    });
    await this.audit.record({
      action: 'library.updated',
      userId: user.id,
      ip,
      targetType: 'Library',
      targetId: id,
      details: { fields: Object.keys(input).filter((key) => input[key as keyof UpdateLibraryDto] !== undefined) },
    });
    return this.get(id, user);
  }

  async remove(id: string, user: SessionUser, ip?: string, transferTo?: string): Promise<void> {
    const library = await this.get(id, user);
    if (library.isSystem) throw systemProtected();
    let moved = 0;
    if (transferTo) {
      if (transferTo === id) throw badRequest('INVALID_TRANSFER_TARGET', 'Escolha outra biblioteca como destino.');
      const target = await this.get(transferTo, user);
      moved = await this.prisma.$transaction(
        async (tx) => {
          await this.lockCatalogs(tx, [id, target.id]);
          const items = await tx.mediaItem.findMany({ where: { libraryId: id }, select: { id: true, type: true } });
          await this.relocate(tx, items, target.id);
          // Inclui o que está na caixa de entrada e ainda não virou obra.
          await tx.inboxFile.updateMany({ where: { libraryId: id }, data: { libraryId: target.id } });
          await tx.library.delete({ where: { id } });
          return items.length;
        },
        { maxWait: 15_000, timeout: 60_000 },
      );
    } else {
      if (library.itemCount > 0) {
        throw conflict('LIBRARY_NOT_EMPTY', 'A biblioteca possui itens e não pode ser removida.');
      }
      // A FK Restrict de MediaItem protege contra inserções concorrentes.
      await this.prisma.library.delete({ where: { id } });
    }
    await this.audit.record({
      action: 'library.deleted',
      userId: user.id,
      ip,
      targetType: 'Library',
      targetId: id,
      details: { name: library.name, ...(transferTo ? { transferTo, moved } : {}) },
    });
  }

  /** Mudança apenas lógica: ids, versões, arquivos, legendas e histórico permanecem. */
  async move(input: MoveMediaDto, user: SessionUser, ip?: string): Promise<{ libraryId: string; moved: number }> {
    const target = await this.get(input.libraryId, user);
    const select = { id: true, type: true, libraryId: true };
    const sources = await this.prisma.mediaItem.findMany({
      where: { id: { in: input.mediaItemIds }, ...visibleItems(user) },
      select,
    });
    if (sources.length !== input.mediaItemIds.length) throw notFound('Mídia não encontrada.');
    const pending = sources.filter((item) => item.libraryId !== target.id);
    if (!pending.length) return { libraryId: target.id, moved: 0 };
    const locked = new Set([target.id, ...pending.map((item) => item.libraryId)]);

    await this.prisma.$transaction(
      async (tx) => {
        await this.lockCatalogs(tx, [...locked]);
        // Relê sob a trava: outra operação pode ter movido ou excluído algo.
        const items = await tx.mediaItem.findMany({ where: { id: { in: pending.map((i) => i.id) } }, select });
        if (items.length !== pending.length || items.some((item) => !locked.has(item.libraryId))) {
          throw conflict('CONCURRENT_UPDATE', 'As obras mudaram durante a operação. Tente novamente.');
        }
        await this.relocate(tx, items, target.id);
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
    await this.audit.record({
      action: 'media.moved',
      userId: user.id,
      ip,
      targetType: 'Library',
      targetId: target.id,
      details: { mediaItemIds: pending.map((item) => item.id) },
    });
    return { libraryId: target.id, moved: pending.length };
  }

  async editBatch(input: BatchMetadataDto, user: SessionUser, ip?: string): Promise<{ updated: number }> {
    const { mediaItemIds, ...fields } = input;
    const data = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    const edited = Object.keys(data);
    if (!edited.length) throw badRequest('VALIDATION_ERROR', 'Informe ao menos um campo para alterar.');

    await this.prisma.$transaction(
      async (tx) => {
        const items = await tx.mediaItem.findMany({
          where: { id: { in: mediaItemIds }, ...visibleItems(user) },
          select: { id: true, lockedFields: true },
        });
        if (items.length !== mediaItemIds.length) throw notFound('Mídia não encontrada.');
        for (const item of items) {
          const lockedFields = [...new Set([...item.lockedFields, ...edited])];
          await tx.mediaItem.update({ where: { id: item.id }, data: { ...data, lockedFields } });
        }
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
    await this.audit.record({
      action: 'media.batch_updated',
      userId: user.id,
      ip,
      targetType: 'MediaItem',
      details: { mediaItemIds, fields: edited },
    });
    return { updated: mediaItemIds.length };
  }

  /** Mesma trava do catálogo usada pelo worker; em ordem fixa para não haver deadlock. */
  private async lockCatalogs(tx: Prisma.TransactionClient, libraryIds: string[]): Promise<void> {
    for (const libraryId of [...libraryIds].sort()) await lockCatalog(tx, libraryId);
  }

  private async relocate(
    tx: Prisma.TransactionClient,
    items: { id: string; type: string }[],
    libraryId: string,
  ): Promise<void> {
    const target = await tx.library.findUnique({ where: { id: libraryId }, select: { type: true } });
    if (!target) throw libraryNotFound();
    assertAccepts(target.type, items);
    if (!items.length) return;
    const ids = items.map((item) => item.id);
    await tx.mediaItem.updateMany({ where: { id: { in: ids } }, data: { libraryId } });
    await tx.inboxFile.updateMany({ where: { mediaItemId: { in: ids } }, data: { libraryId } });
  }

  async items(id: string, query: ItemsQueryDto, user: SessionUser): Promise<Page<MediaCard>> {
    await this.get(id, user);
    return this.cards.search({ ...query, libraryId: id }, user);
  }

  private async planFolders(folders: LibraryFolderInput[]) {
    const ids = [...new Set(folders.map((folder) => folder.storageLocationId))];
    const locations = await this.prisma.storageLocation.findMany({ where: { id: { in: ids } } });
    const paths = new Map(locations.map((location) => [location.id, location.path]));
    const missing = ids.some((id) => !paths.has(id));
    if (missing) throw badRequest('STORAGE_NOT_FOUND', 'Local de armazenamento inexistente.');

    const records: FolderRecord[] = [];
    const disk: PlannedFolder[] = [];
    for (const folder of folders) {
      const planned = await this.storage.planFolder(paths.get(folder.storageLocationId)!, folder.path);
      records.push({ storageLocationId: folder.storageLocationId, relativePath: planned.relativePath });
      disk.push(planned);
    }
    return { records, disk };
  }

  /** As pastas só são criadas depois de o banco aceitar tudo; em falha, as novas são desfeitas. */
  private async withFolders<T>(
    planned: { disk: PlannedFolder[] } | null,
    write: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const created: string[] = [];
    try {
      return await this.prisma.$transaction(async (tx) => {
        const result = await write(tx);
        for (const folder of planned?.disk ?? []) await this.storage.createFolder(folder, created);
        return result;
      });
    } catch (error) {
      if (created.length) await this.storage.removeCreated(created);
      throw error;
    }
  }

  /** Padrão: Administrator. Quem não é admin mantém o próprio papel para não perder o acesso. */
  private async accessRoles(requested: string[] | undefined, user: SessionUser): Promise<string[]> {
    const ids = new Set(requested);
    if (!requested) {
      const admin = await this.prisma.role.findUniqueOrThrow({ where: { name: ADMINISTRATOR_ROLE } });
      ids.add(admin.id);
    }
    if (!isAdministrator(user)) ids.add(user.role.id);
    return [...ids];
  }
}
