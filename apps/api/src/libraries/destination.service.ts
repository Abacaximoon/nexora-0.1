import { Injectable } from '@nestjs/common';
import type { Prisma } from '@nexora/database';
import { inspectDirectory } from '@nexora/media';
import { AppError } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { StorageService } from '../storage/storage.service';
import { ensureManagedFolder, ensureSystemLibrary } from './system-library';

/** Provisionamento da biblioteca de sistema e preparação do destino de um envio. */
@Injectable()
export class DestinationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** Nada é criado antes do setup. Devolve o id da biblioteca de sistema. */
  async systemLibraryId(): Promise<string | null> {
    const current = await this.prisma.library.findFirst({
      where: { isSystem: true },
      select: { id: true, _count: { select: { folders: true } } },
    });
    if (current?._count.folders) return current.id;
    const completed =
      current !== null ||
      (await this.prisma.serverSetting.findUnique({ where: { key: 'setup.completed' } })) !== null ||
      (await this.prisma.user.count()) > 0;
    if (!completed) return null;
    return this.provision(async (tx, created) => (await ensureSystemLibrary(tx, this.storage.guard, created)).id);
  }

  async ensureFolder(libraryId: string): Promise<void> {
    if (await this.prisma.libraryFolder.count({ where: { libraryId } })) return;
    await this.provision((tx, created) => ensureManagedFolder(tx, this.storage.guard, libraryId, created));
  }

  /**
   * Garante uma pasta e recusa (507) quando nenhuma pasta gravável comporta o arquivo. Destino offline
   * não impede o envio: o worker o mantém na caixa de entrada até ser reprocessado.
   */
  async prepare(libraryId: string, bytes: number): Promise<void> {
    await this.ensureFolder(libraryId);
    const folders = await this.prisma.libraryFolder.findMany({
      where: { libraryId },
      include: { storageLocation: true },
    });
    let lacking = false;
    for (const folder of folders) {
      try {
        const location = await this.storage.guard.resolve(folder.storageLocation.path);
        const info = await inspectDirectory(await this.storage.guard.resolveInside(location, folder.relativePath));
        if (!info.writable) continue;
        if (info.freeBytes === null || info.freeBytes >= bytes) return;
        lacking = true;
      } catch {
        // Pasta inacessível: tenta a próxima.
      }
    }
    if (lacking) {
      throw new AppError(507, 'INSUFFICIENT_STORAGE', 'Espaço insuficiente na biblioteca de destino.');
    }
  }

  private async provision<T>(run: (tx: Prisma.TransactionClient, created: string[]) => Promise<T>): Promise<T> {
    const created: string[] = [];
    try {
      return await this.prisma.$transaction((tx) => run(tx, created), { maxWait: 10_000, timeout: 20_000 });
    } catch (error) {
      if (created.length) await this.storage.removeCreated(created);
      throw error;
    }
  }
}
