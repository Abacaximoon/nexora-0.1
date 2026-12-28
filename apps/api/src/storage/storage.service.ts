import { Inject, Injectable } from '@nestjs/common';
import { reconcileFiles, verifyFilesystem } from '@nexora/catalog';
import type { StorageLocation } from '@nexora/database';
import type { StorageLocationDto } from '@nexora/shared';
import { mkdir, realpath, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { AuditService } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { badRequest, conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { isReservedPath } from '../libraries/system-library';
import { inspectDirectory, listRoot, statusOf, type AvailableRoot, type DirectoryInfo } from '@nexora/media';
import { isWithin, PathGuard } from '@nexora/media';

export interface PreparedFolder {
  absolutePath: string;
  relativePath: string;
}

export interface PlannedFolder extends PreparedFolder {
  locationPath: string;
  exists: boolean;
}

export interface UsageRow {
  storageLocationId: string;
  libraryId: string;
  name: string;
  bytes: number;
}

/** Caminho real do ancestral existente mais próximo, seguido do que ainda não foi criado. */
async function canonical(target: string): Promise<string> {
  const missing: string[] = [];
  for (let current = target; ; current = path.dirname(current)) {
    try {
      return path.join(await realpath(current), ...missing);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || current === path.dirname(current)) throw error;
      missing.unshift(path.basename(current));
    }
  }
}

@Injectable()
export class StorageService {
  readonly guard: PathGuard;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(ENV) env: AppEnv,
  ) {
    this.guard = new PathGuard(env.mediaRoots);
  }

  available(): Promise<AvailableRoot[]> {
    return Promise.all(this.guard.roots.map((root) => listRoot(root)));
  }

  /** Valida o caminho de um novo local: permitido, existente e legível. */
  async validateLocationPath(input: string): Promise<{ path: string; info: DirectoryInfo }> {
    const resolved = await this.guard.resolve(input);
    const info = await inspectDirectory(resolved);
    if (!info.isDirectory || !info.readable) {
      throw badRequest('PATH_NOT_FOUND', 'O caminho não é uma pasta existente e legível.', { path: resolved });
    }
    if (await this.isReservedLocation(resolved)) {
      throw conflict('STORAGE_PATH_RESERVED', 'Pastas iniciadas por ".nexora-" são reservadas do Nexora.');
    }
    return { path: resolved, info };
  }

  /**
   * Confere o caminho informado e o real (links, junctions, nomes curtos), sempre abaixo das raízes:
   * o que houver acima de uma raiz configurada pelo administrador não conta.
   */
  private async isReservedLocation(resolved: string): Promise<boolean> {
    const real = await canonical(resolved);
    for (const root of this.guard.roots) {
      for (const [from, to] of [
        [root, resolved],
        [await canonical(root).catch(() => root), real],
      ] as const) {
        if (isWithin(from, to) && isReservedPath(path.relative(from, to))) return true;
      }
    }
    return false;
  }

  /** Valida uma pasta de biblioteca dentro do local, sem criar nada. */
  async planFolder(locationPath: string, input = ''): Promise<PlannedFolder> {
    const absolutePath = await this.guard.resolveInside(locationPath, input);
    const info = await inspectDirectory(absolutePath);
    if (!info.exists) {
      if (!(await inspectDirectory(locationPath)).writable) {
        throw badRequest('FOLDER_NOT_FOUND', 'A pasta não existe e o local não permite criá-la.');
      }
      // O primeiro ancestral existente precisa ser uma pasta.
      let parent = path.dirname(absolutePath);
      let above = await inspectDirectory(parent);
      while (!above.exists && parent !== path.dirname(parent)) {
        parent = path.dirname(parent);
        above = await inspectDirectory(parent);
      }
      if (!above.isDirectory) throw badRequest('FOLDER_NOT_CREATED', 'Não foi possível criar a pasta.');
    } else if (!info.isDirectory || !info.readable) {
      throw badRequest('FOLDER_NOT_FOUND', 'O caminho não é uma pasta legível.');
    }
    const relativePath = path.relative(locationPath, absolutePath).split(path.sep).join('/');
    // O nome literal é decidido ao gravar a biblioteca, que pode já possuí-lo; um alias nunca passa.
    // Relativo ao local, para não afetar locais antigos que já estejam dentro de uma pasta assim.
    const real = path.relative(await canonical(locationPath), await canonical(absolutePath));
    if (!isReservedPath(relativePath) && isReservedPath(real)) {
      throw conflict('LIBRARY_FOLDER_RESERVED', 'Pastas iniciadas por ".nexora-" são reservadas do Nexora.');
    }
    return { locationPath, absolutePath, relativePath, exists: info.exists };
  }

  /** Cria a pasta planejada e anota em `created` o que passou a existir, para poder desfazer. */
  async createFolder(folder: PlannedFolder, created: string[]): Promise<void> {
    if (folder.exists) return;
    const first = await mkdir(folder.absolutePath, { recursive: true }).catch(() => {
      throw badRequest('FOLDER_NOT_CREATED', 'Não foi possível criar a pasta.');
    });
    if (first) {
      // Do mais profundo ao mais raso, para remover nessa ordem.
      for (let current = folder.absolutePath; ; current = path.dirname(current)) {
        created.push(current);
        if (path.relative(first, current) === '' || current === path.dirname(current)) break;
      }
    }
    await this.guard.resolveInside(folder.locationPath, folder.absolutePath);
  }

  /** rmdir só remove pastas vazias: nada com conteúdo é tocado. */
  async removeCreated(created: string[]): Promise<void> {
    for (const directory of created) await rmdir(directory).catch(() => undefined);
  }

  /** Estado atual sem acessar o disco quando o local saiu das raízes permitidas. */
  async inspectLocation(locationPath: string): Promise<DirectoryInfo | null> {
    try {
      return await inspectDirectory(await this.guard.resolve(locationPath));
    } catch {
      return null;
    }
  }

  async usage(): Promise<UsageRow[]> {
    const rows = await this.prisma.$queryRaw<
      { storageLocationId: string; libraryId: string; name: string; bytes: bigint | null }[]
    >`
      SELECT f."storageLocationId", l."id" AS "libraryId", l."name", SUM(f."bytes")::bigint AS "bytes"
      FROM "MediaFile" f
      JOIN "MediaVersion" v ON v."id" = f."versionId"
      LEFT JOIN "Episode" e ON e."id" = v."episodeId"
      LEFT JOIN "Season" s ON s."id" = e."seasonId"
      JOIN "MediaItem" m ON m."id" = COALESCE(v."mediaItemId", s."seriesId")
      JOIN "Library" l ON l."id" = m."libraryId"
      GROUP BY f."storageLocationId", l."id", l."name"
      ORDER BY l."name"`;
    return rows.map((row) => ({ ...row, bytes: Number(row.bytes ?? 0) }));
  }

  async list(): Promise<StorageLocationDto[]> {
    const [locations, usage] = await Promise.all([
      this.prisma.storageLocation.findMany({ orderBy: { name: 'asc' } }),
      this.usage(),
    ]);
    return Promise.all(locations.map((location) => this.toDto(location, usage)));
  }

  async create(name: string, input: string, userId: string, ip?: string): Promise<StorageLocationDto> {
    const { path: resolved, info } = await this.validateLocationPath(input);
    const duplicate = await this.prisma.storageLocation.findFirst({
      where: { OR: [{ name }, { path: resolved }] },
    });
    if (duplicate) throw conflict('STORAGE_EXISTS', 'Já existe um local com esse nome ou caminho.');
    const location = await this.prisma.storageLocation.create({
      data: {
        name,
        path: resolved,
        status: statusOf(info),
        filesystemId: info.filesystemId,
        lastCheckedAt: new Date(),
      },
    });
    await this.audit.record({
      action: 'storage.created',
      userId,
      ip,
      targetType: 'StorageLocation',
      targetId: location.id,
      details: { name, path: resolved },
    });
    return this.toDto(location, []);
  }

  async check(id: string): Promise<StorageLocationDto> {
    const current = await this.prisma.storageLocation.findUnique({ where: { id } });
    if (!current) throw notFound('Local de armazenamento não encontrado.');
    const info = await this.inspectLocation(current.path);
    // Montagem ausente: não reconcilia nem adota o sistema de arquivos vazio.
    if (info && !(await verifyFilesystem(this.prisma, this.guard, current))) {
      const offline = await this.prisma.storageLocation.findUniqueOrThrow({ where: { id } });
      return this.toDto(offline, await this.usage());
    }
    const location = await this.prisma.storageLocation.update({
      where: { id },
      data: {
        status: info ? statusOf(info) : 'UNAVAILABLE',
        filesystemId: info?.filesystemId ?? current.filesystemId,
        lastCheckedAt: new Date(),
      },
    });
    const reconciled = await reconcileFiles(
      this.prisma,
      this.guard,
      { storageLocationId: id },
      info?.readable ?? false,
    );
    if (reconciled.unavailable || reconciled.restored) {
      await this.audit.record({
        action: 'storage.availability_changed',
        targetType: 'StorageLocation',
        targetId: id,
        details: { ...reconciled },
      });
    }
    return this.toDto(location, await this.usage());
  }

  private async toDto(location: StorageLocation, usage: UsageRow[]): Promise<StorageLocationDto> {
    const info = await this.inspectLocation(location.path);
    const mine = usage.filter((row) => row.storageLocationId === location.id);
    const unmounted =
      location.status === 'UNAVAILABLE' &&
      Boolean(location.filesystemId && info?.filesystemId && info.filesystemId !== location.filesystemId);
    return {
      id: location.id,
      name: location.name,
      path: location.path,
      status: info && !unmounted ? statusOf(info) : 'UNAVAILABLE',
      readable: !unmounted && (info?.readable ?? false),
      writable: !unmounted && (info?.writable ?? false),
      isReadOnlyDetected: Boolean(info?.readable && !info.writable),
      totalBytes: info?.totalBytes ?? null,
      freeBytes: info?.freeBytes ?? null,
      usedBytes: mine.reduce((sum, row) => sum + row.bytes, 0),
      filesystemId: unmounted ? location.filesystemId : (info?.filesystemId ?? location.filesystemId),
      lastCheckedAt: location.lastCheckedAt?.toISOString() ?? null,
      libraryUsage: mine.map(({ libraryId, name, bytes }) => ({ libraryId, name, bytes })),
    };
  }
}
