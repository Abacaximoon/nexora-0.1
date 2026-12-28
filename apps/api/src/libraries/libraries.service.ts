import { Injectable } from '@nestjs/common';
import type { Prisma } from '@nexora/database';
import {
  ADMINISTRATOR_ROLE,
  type LibraryDto,
  type MediaCard,
  type Page,
  type SessionUser,
} from '@nexora/shared';
import { CardsService } from '../catalog/cards.service';
import { AuditService } from '../core/audit.service';
import { badRequest, conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { StorageService, type PlannedFolder } from '../storage/storage.service';
import type { CreateLibraryDto, ItemsQueryDto, LibraryFolderInput, UpdateLibraryDto } from './library.dto';
import { assertNoOverlap, assertRolesExist, insertLibrary, uniqueFolders, type FolderRecord } from './library.writer';
import {
  isAdministrator,
  libraryInclude,
  toLibraryDto,
} from './mappers';

@Injectable()
export class LibrariesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly cards: CardsService,
  ) {}

  private visibleTo(user: SessionUser): Prisma.LibraryWhereInput {
    return isAdministrator(user) ? {} : { access: { some: { roleId: user.role.id } } };
  }

  async list(user: SessionUser): Promise<LibraryDto[]> {
    const libraries = await this.prisma.library.findMany({
      where: this.visibleTo(user),
      include: libraryInclude,
      orderBy: { name: 'asc' },
    });
    return libraries.map((library) => toLibraryDto(library, user));
  }

  /** Bibliotecas sem acesso respondem 404 para não revelar que existem. */
  async get(id: string, user: SessionUser): Promise<LibraryDto> {
    const library = await this.prisma.library.findFirst({
      where: { id, ...this.visibleTo(user) },
      include: libraryInclude,
    });
    if (!library) throw notFound('Biblioteca não encontrada.');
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
    await this.get(id, user);
    const { folders, roleIds, ...data } = input;
    const planned = folders ? await this.planFolders(folders) : null;
    const prepared = planned?.records;
    const roles = roleIds ? await this.accessRoles(roleIds, user) : null;

    await this.withFolders(planned, async (tx) => {
      if (prepared) await assertNoOverlap(tx, prepared, id);
      // Sempre toca a biblioteca para atualizar updatedAt.
      await tx.library.update({ where: { id }, data: { ...data, updatedAt: new Date() } });
      if (prepared) {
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

  async remove(id: string, user: SessionUser, ip?: string): Promise<void> {
    const library = await this.get(id, user);
    if (library.itemCount > 0) {
      throw conflict('LIBRARY_NOT_EMPTY', 'A biblioteca possui itens e não pode ser removida.');
    }
    // A FK Restrict de MediaItem protege contra inserções concorrentes.
    await this.prisma.library.delete({ where: { id } });
    await this.audit.record({
      action: 'library.deleted',
      userId: user.id,
      ip,
      targetType: 'Library',
      targetId: id,
      details: { name: library.name },
    });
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
