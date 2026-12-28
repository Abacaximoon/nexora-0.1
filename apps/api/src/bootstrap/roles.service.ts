import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { Prisma } from '@nexora/database';
import { ADMINISTRATOR_ROLE, DEFAULT_ROLES, PERMISSIONS } from '@nexora/shared';
import { PrismaService } from '../core/prisma.service';
import { DestinationService } from '../libraries/destination.service';

/**
 * Idempotente e seguro sob concorrência (ON CONFLICT DO NOTHING). Administrator sempre recebe
 * tudo; os demais papéis só recebem o padrão ao serem criados, preservando ajustes do admin.
 */
export async function ensureRoles(db: Prisma.TransactionClient): Promise<void> {
  await db.permission.createMany({
    data: Object.entries(PERMISSIONS).map(([code, description]) => ({ code, description })),
    skipDuplicates: true,
  });
  const permissions = await db.permission.findMany({ select: { id: true, code: true } });
  const idByCode = new Map(permissions.map((permission) => [permission.code, permission.id]));

  for (const role of DEFAULT_ROLES) {
    const created = await db.role.createMany({
      data: [{ name: role.name, description: role.description, isSystem: true }],
      skipDuplicates: true,
    });
    if (created.count === 0 && role.name !== ADMINISTRATOR_ROLE) continue;
    const { id } = await db.role.findUniqueOrThrow({ where: { name: role.name }, select: { id: true } });
    await db.rolePermission.createMany({
      data: role.permissions.map((code) => ({ roleId: id, permissionId: idByCode.get(code)! })),
      skipDuplicates: true,
    });
  }
}

@Injectable()
export class RolesBootstrapService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RolesBootstrapService.name);
  private retry?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly destinations: DestinationService,
  ) {}

  onApplicationBootstrap(): void {
    void this.run(1000);
  }

  onModuleDestroy(): void {
    clearTimeout(this.retry);
  }

  private async run(delayMs: number): Promise<void> {
    try {
      await this.prisma.$transaction((tx) => ensureRoles(tx), { timeout: 20_000 });
      // Só tem efeito em instalações já configuradas (inclusive após upgrade).
      await this.destinations.systemLibraryId();
      this.logger.log('Papéis e permissões verificados.');
    } catch (error) {
      this.logger.warn(
        `Não foi possível preparar os papéis (nova tentativa em ${delayMs / 1000}s): ${(error as Error).message.trim().split('\n').at(-1)}`,
      );
      this.retry = setTimeout(() => void this.run(Math.min(delayMs * 2, 30_000)), delayMs);
      this.retry.unref();
    }
  }
}
