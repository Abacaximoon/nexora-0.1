import type { Prisma } from '@nexora/database';
import { slugify, type LibraryLayout, type LibraryType } from '@nexora/shared';
import { badRequest, conflict } from '../core/errors';
import { isReservedPath } from './system-library';

export interface FolderRecord {
  storageLocationId: string;
  relativePath: string;
}

export interface NewLibrary {
  name: string;
  type: LibraryType;
  description?: string | null;
  icon?: string | null;
  layout?: LibraryLayout;
  coverAspect?: string;
  metadataLanguage?: string;
  autoOrganize?: boolean;
  watchEnabled?: boolean;
}

export async function assertRolesExist(db: Prisma.TransactionClient, roleIds: string[]): Promise<void> {
  const found = await db.role.count({ where: { id: { in: roleIds } } });
  if (found !== roleIds.length) throw badRequest('ROLE_NOT_FOUND', 'Um dos papéis informados não existe.');
}

export function uniqueFolders(folders: FolderRecord[]): FolderRecord[] {
  return [...new Map(folders.map((f) => [`${f.storageLocationId}\0${f.relativePath}`, f])).values()];
}

/** Mesma pasta, ou uma dentro da outra, no mesmo local ("" é a raiz). */
export function foldersOverlap(a: FolderRecord, b: FolderRecord): boolean {
  if (a.storageLocationId !== b.storageLocationId) return false;
  // Windows não diferencia maiúsculas; no Linux são pastas distintas.
  const normalize = (value: string) => {
    const trimmed = value.replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
    return trimmed ? `${process.platform === 'win32' ? trimmed.toLowerCase() : trimmed}/` : '';
  };
  const x = normalize(a.relativePath);
  const y = normalize(b.relativePath);
  return x.startsWith(y) || y.startsWith(x);
}

export const folderOverlap = () =>
  conflict('LIBRARY_FOLDER_OVERLAP', 'Uma pasta não pode ser igual ou estar dentro da pasta de outra biblioteca.');

/**
 * Serializa as checagens até o fim da transação. `kept` são as pastas que a biblioteca já tem: as
 * gerenciadas pelo Nexora (reservadas) podem permanecer, mas não podem ser escolhidas por outra.
 */
export async function assertNoOverlap(
  db: Prisma.TransactionClient,
  folders: FolderRecord[],
  libraryId?: string,
  kept: FolderRecord[] = [],
): Promise<void> {
  if (!folders.length) return;
  const same = (a: FolderRecord, b: FolderRecord) =>
    a.storageLocationId === b.storageLocationId && a.relativePath === b.relativePath;
  if (folders.some((f) => isReservedPath(f.relativePath) && !kept.some((k) => same(k, f)))) {
    throw conflict('LIBRARY_FOLDER_RESERVED', 'Pastas iniciadas por ".nexora-" são reservadas do Nexora.');
  }
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nexora.library-folders'))`;
  const others = await db.libraryFolder.findMany({
    where: {
      storageLocationId: { in: folders.map((f) => f.storageLocationId) },
      ...(libraryId ? { libraryId: { not: libraryId } } : {}),
    },
    select: { storageLocationId: true, relativePath: true },
  });
  // Pastas reservadas (sistema e gerenciadas) são ocultas para os scans: não contam como sobreposição.
  const chosen = (list: FolderRecord[]) => list.filter((f) => !isReservedPath(f.relativePath));
  const taken = chosen(others);
  if (chosen(folders).some((folder) => taken.some((other) => foldersOverlap(folder, other)))) throw folderOverlap();
}

async function uniqueSlug(db: Prisma.TransactionClient, name: string): Promise<string> {
  const base = slugify(name) || 'biblioteca';
  const taken = new Set(
    (await db.library.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } })).map(
      (row) => row.slug,
    ),
  );
  let slug = base;
  for (let suffix = 2; taken.has(slug); suffix += 1) slug = `${base}-${suffix}`;
  return slug;
}

export async function insertLibrary(
  db: Prisma.TransactionClient,
  data: NewLibrary,
  folders: FolderRecord[],
  roleIds: string[],
): Promise<{ id: string }> {
  const ids = [...new Set(roleIds)];
  await assertRolesExist(db, ids);
  await assertNoOverlap(db, folders);
  return db.library.create({
    data: {
      ...data,
      slug: await uniqueSlug(db, data.name),
      folders: { create: uniqueFolders(folders) },
      access: { create: ids.map((roleId) => ({ roleId })) },
    },
    select: { id: true },
  });
}
