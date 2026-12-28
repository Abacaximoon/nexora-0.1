import type { Prisma } from '@nexora/database';
import { inspectDirectory, isWithin, statusOf, type DirectoryInfo, type PathGuard } from '@nexora/media';
import { ADMINISTRATOR_ROLE, slugify } from '@nexora/shared';
import { lstat, mkdir } from 'node:fs/promises';
import path from 'node:path';

export const SYSTEM_LIBRARY_NAME = 'Não classificados';
const RESERVED_PREFIX = '.nexora-';
/** Nomes iniciados por "." são ignorados pelos scans de todas as outras bibliotecas. */
export const SYSTEM_FOLDER = `${RESERVED_PREFIX}unclassified`;
export const managedFolder = (libraryId: string) => `${RESERVED_PREFIX}libraries/${libraryId}`;

export const isReservedPath = (value: string) =>
  value.split(/[\\/]/).some((segment) => segment.toLowerCase().startsWith(RESERVED_PREFIX));

type Tx = Prisma.TransactionClient;

interface Writable {
  storageLocationId: string | null;
  path: string;
  info: DirectoryInfo;
}

async function writable(guard: PathGuard, input: string): Promise<{ path: string; info: DirectoryInfo } | null> {
  try {
    const resolved = await guard.resolve(input);
    const info = await inspectDirectory(resolved);
    return info.isDirectory && info.writable ? { path: resolved, info } : null;
  } catch {
    return null;
  }
}

/**
 * Locais cadastrados primeiro; depois raízes permitidas que não contêm nem estão dentro de um deles,
 * para não gravar no ponto de montagem vazio de um disco desconectado.
 */
async function writableLocations(tx: Tx, guard: PathGuard): Promise<Writable[]> {
  const locations = await tx.storageLocation.findMany({ orderBy: { createdAt: 'asc' } });
  const found: Writable[] = [];
  for (const location of locations) {
    const usable = await writable(guard, location.path);
    if (!usable) continue;
    const { filesystemId } = usable.info;
    if (location.filesystemId && filesystemId && location.filesystemId !== filesystemId) continue;
    found.push({ storageLocationId: location.id, ...usable });
  }
  for (const root of guard.roots) {
    const taken = locations.some(
      (l) => isWithin(root, path.resolve(l.path)) || isWithin(path.resolve(l.path), root),
    );
    if (taken) continue;
    const usable = await writable(guard, root);
    if (usable) found.push({ storageLocationId: null, ...usable });
  }
  return found;
}

/** Cria a pasta reservada sem seguir links nem substituir arquivos existentes. */
async function reserve(guard: PathGuard, base: string, relative: string, created: string[]): Promise<boolean> {
  try {
    let current = base;
    for (const segment of relative.split('/')) {
      current = path.join(current, segment);
      try {
        await mkdir(current);
        // Mais profundas primeiro, para desfazer nessa ordem.
        created.unshift(current);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
      if (!(await lstat(current)).isDirectory()) return false;
    }
    await guard.resolveInside(base, current);
    return true;
  } catch {
    return false;
  }
}

async function locationName(tx: Tx): Promise<string> {
  const taken = new Set((await tx.storageLocation.findMany({ select: { name: true } })).map((l) => l.name));
  let name = 'Nexora';
  for (let suffix = 2; taken.has(name); suffix += 1) name = `Nexora ${suffix}`;
  return name;
}

/** Sem local gravável não faz nada: a próxima chamada tenta de novo. */
async function addFolder(tx: Tx, guard: PathGuard, libraryId: string, relative: string, created: string[]) {
  for (const candidate of await writableLocations(tx, guard)) {
    if (!(await reserve(guard, candidate.path, relative, created))) continue;
    const storageLocationId =
      candidate.storageLocationId ??
      (
        await tx.storageLocation.create({
          data: {
            name: await locationName(tx),
            path: candidate.path,
            status: statusOf(candidate.info),
            filesystemId: candidate.info.filesystemId,
            lastCheckedAt: new Date(),
          },
        })
      ).id;
    await tx.libraryFolder.create({ data: { libraryId, storageLocationId, relativePath: relative } });
    return;
  }
}

const lock = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nexora.system-library'))`;

/** Dá uma pasta gerenciada a uma biblioteca que não tem nenhuma. */
export async function ensureManagedFolder(tx: Tx, guard: PathGuard, libraryId: string, created: string[]) {
  await lock(tx);
  const library = await tx.library.findUnique({ where: { id: libraryId }, include: { folders: true } });
  if (!library || library.folders.length) return;
  const relative = library.isSystem ? SYSTEM_FOLDER : managedFolder(library.id);
  await addFolder(tx, guard, library.id, relative, created);
}

async function systemSlug(tx: Tx): Promise<string> {
  const base = slugify(SYSTEM_LIBRARY_NAME);
  const rows = await tx.library.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } });
  const taken = new Set(rows.map((l) => l.slug));
  let slug = base;
  for (let suffix = 2; taken.has(slug); suffix += 1) slug = `${base}-${suffix}`;
  return slug;
}

/**
 * Idempotente e serializada. O chamador garante que o setup terminou (ou está na transação dele).
 * Acesso inicial: Administrator e papéis que enviam mídia; convidado e infantil não recebem.
 */
export async function ensureSystemLibrary(tx: Tx, guard: PathGuard, created: string[]): Promise<{ id: string }> {
  await lock(tx);
  const current = await tx.library.findFirst({ where: { isSystem: true }, include: { folders: true } });
  if (current) {
    if (!current.folders.length) await addFolder(tx, guard, current.id, SYSTEM_FOLDER, created);
    return { id: current.id };
  }
  const roles = await tx.role.findMany({
    where: {
      OR: [{ name: ADMINISTRATOR_ROLE }, { permissions: { some: { permission: { code: 'media.upload' } } } }],
    },
    select: { id: true },
  });
  const { id } = await tx.library.create({
    data: {
      name: SYSTEM_LIBRARY_NAME,
      slug: await systemSlug(tx),
      type: 'MIXED',
      isSystem: true,
      access: { create: roles.map((role) => ({ roleId: role.id })) },
    },
  });
  await addFolder(tx, guard, id, SYSTEM_FOLDER, created);
  return { id };
}

/** Acompanha a permissão de envio quando um papel é criado ou editado. */
export async function syncSystemAccess(tx: Tx, roleId: string, had: boolean, has: boolean): Promise<void> {
  if (had === has) return;
  const library = await tx.library.findFirst({ where: { isSystem: true }, select: { id: true } });
  if (!library) return;
  if (has) await tx.libraryAccess.createMany({ data: [{ roleId, libraryId: library.id }], skipDuplicates: true });
  else await tx.libraryAccess.deleteMany({ where: { roleId, libraryId: library.id } });
}
