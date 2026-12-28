import type { Prisma } from '@nexora/database';
import { slugify, type LibraryLayout, type LibraryType } from '@nexora/shared';
import { badRequest, conflict } from '../core/errors';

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

/** Serializa as checagens até o fim da transação. */
export async function assertNoOverlap(
  db: Prisma.TransactionClient,
  folders: FolderRecord[],
  libraryId?: string,
): Promise<void> {
  if (!folders.length) return;
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nexora.library-folders'))`;
  const others = await db.libraryFolder.findMany({
    where: {
      storageLocationId: { in: folders.map((f) => f.storageLocationId) },
      ...(libraryId ? { libraryId: { not: libraryId } } : {}),
    },
    select: { storageLocationId: true, relativePath: true },
  });
  if (folders.some((folder) => others.some((other) => foldersOverlap(folder, other)))) throw folderOverlap();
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
