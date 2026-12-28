import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { AuthController, UpdatePreferencesDto } from '../src/auth/auth.controller';
import { REQUIRED_ALL } from '../src/auth/decorators';
import { toPreferences } from '../src/auth/session-user';
import { createValidationPipe } from '../src/core/validation';
import { LibrariesController } from '../src/libraries/libraries.controller';
import { LibrariesService } from '../src/libraries/libraries.service';
import { BatchMetadataDto, MoveMediaDto } from '../src/libraries/library.dto';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const M = '33333333-3333-4333-8333-333333333333';
const admin = { id: 'u', role: { id: 'r', name: 'Administrator' }, permissions: ['library.manage'] } as never;

const validate = (metatype: new () => object, value: unknown) =>
  createValidationPipe().transform(value, { type: 'body', metatype });

interface Item { id: string; libraryId: string; type: string; lockedFields: string[] }
type ById = { where: { id: string } };
type ItemFilter = { where: { id?: { in: string[] }; libraryId?: string } };
type Preferences = Record<string, unknown>;

function setup({
  items = [{ id: M, libraryId: A, type: 'MOVIE', lockedFields: ['title'] }] as Item[],
  target = {} as Record<string, unknown>,
  source = {} as Record<string, unknown>,
  visible = [A, B],
} = {}) {
  const libraries: Record<string, Record<string, unknown>> = {
    [A]: { id: A, name: 'A', type: 'MIXED', isSystem: false, ...source },
    [B]: { id: B, name: 'B', type: 'MIXED', isSystem: false, ...target },
  };
  const row = (id: string) => ({
    ...libraries[id],
    folders: [],
    access: [],
    _count: { items: items.filter((i) => i.libraryId === id).length },
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const writes: { model: string; op: string; args: unknown }[] = [];
  const write = (model: string, op: string) =>
    vi.fn(async (args: unknown) => {
      writes.push({ model, op, args });
      return { count: 1 };
    });
  const tx = {
    $executeRaw: vi.fn(async () => 0),
    library: {
      findUnique: async ({ where }: ById) => (libraries[where.id] ? row(where.id) : null),
      delete: write('library', 'delete'),
    },
    mediaItem: {
      findMany: async ({ where }: ItemFilter) =>
        items.filter(
          (i) =>
            (!where.id?.in || where.id.in.includes(i.id)) &&
            (!where.libraryId || where.libraryId === i.libraryId),
        ),
      updateMany: write('mediaItem', 'updateMany'),
      update: write('mediaItem', 'update'),
    },
    inboxFile: { updateMany: write('inboxFile', 'updateMany') },
  };
  const prisma = {
    ...tx,
    library: {
      ...tx.library,
      findFirst: async ({ where }: ById) => (visible.includes(where.id) ? row(where.id) : null),
    },
    $transaction: async (run: (db: typeof tx) => unknown) => run(tx),
  };
  const audit = { record: vi.fn() };
  const service = new LibrariesService(prisma as never, {} as never, audit as never, {} as never);
  return { service, writes, tx, audit };
}

describe('mover obras', () => {
  it('muda somente a biblioteca, sob trava do catálogo, preservando ids', async () => {
    const { service, writes, tx } = setup();
    await expect(service.move({ mediaItemIds: [M], libraryId: B }, admin)).resolves.toEqual({
      libraryId: B,
      moved: 1,
    });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(writes).toEqual([
      { model: 'mediaItem', op: 'updateMany', args: { where: { id: { in: [M] } }, data: { libraryId: B } } },
      { model: 'inboxFile', op: 'updateMany', args: { where: { mediaItemId: { in: [M] } }, data: { libraryId: B } } },
    ]);
  });

  it('é idempotente quando a obra já está no destino', async () => {
    const { service, writes } = setup();
    await expect(service.move({ mediaItemIds: [M], libraryId: A }, admin)).resolves.toMatchObject({ moved: 0 });
    expect(writes).toEqual([]);
  });

  it('exige acesso às duas pontas', async () => {
    await expect(
      setup({ visible: [A] }).service.move({ mediaItemIds: [M], libraryId: B }, admin),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // Obra invisível: a consulta com o filtro de acesso não a devolve.
    await expect(
      setup({ items: [] }).service.move({ mediaItemIds: [M], libraryId: B }, admin),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it.each([
    ['SERIES', 'MOVIE'],
    ['ANIME', 'MOVIE'],
    ['MOVIE', 'SERIES'],
  ])('biblioteca %s recusa obra %s', async (libraryType, type) => {
    const { service, writes } = setup({
      items: [{ id: M, libraryId: A, type, lockedFields: [] }],
      target: { type: libraryType },
    });
    await expect(service.move({ mediaItemIds: [M], libraryId: B }, admin)).rejects.toMatchObject({
      code: 'LIBRARY_TYPE_MISMATCH',
    });
    expect(writes).toEqual([]);
  });
});

describe('editar em lote', () => {
  it('grava os campos informados (null limpa) e trava contra reidentificação', async () => {
    const { service, writes } = setup();
    await expect(
      service.editBatch({ mediaItemIds: [M], year: 2020, contentRating: null }, admin),
    ).resolves.toEqual({ updated: 1 });
    expect(writes).toEqual([
      {
        model: 'mediaItem',
        op: 'update',
        args: { where: { id: M }, data: { year: 2020, contentRating: null, lockedFields: ['title', 'year', 'contentRating'] } },
      },
    ]);
  });

  it('não grava nada se uma obra não for acessível ou não houver campo', async () => {
    const { service, writes } = setup();
    await expect(service.editBatch({ mediaItemIds: [M, B], year: 1 }, admin)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.editBatch({ mediaItemIds: [M] }, admin)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(writes).toEqual([]);
  });

  it('valida os corpos', async () => {
    for (const body of [
      { mediaItemIds: [], libraryId: B },
      { mediaItemIds: [M, M], libraryId: B },
      { mediaItemIds: ['x'], libraryId: B },
      { mediaItemIds: [M] },
    ]) {
      await expect(validate(MoveMediaDto, body)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    await expect(validate(BatchMetadataDto, { mediaItemIds: [M], year: 1500 })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(validate(BatchMetadataDto, { mediaItemIds: [M], overview: null })).resolves.toMatchObject({
      overview: null,
    });
  });

  it('usa as permissões certas e declara batch antes de :id', () => {
    const proto = LibrariesController.prototype;
    expect(Reflect.getMetadata(REQUIRED_ALL, proto.move)).toEqual(['library.view', 'library.manage']);
    expect(Reflect.getMetadata(REQUIRED_ALL, proto.editBatch)).toEqual(['library.view', 'media.edit_metadata']);
    const names = Object.getOwnPropertyNames(proto);
    expect(names.indexOf('editBatch')).toBeLessThan(names.indexOf('update'));
  });
});

describe('remover biblioteca', () => {
  it('não vazia sem destino continua 409', async () => {
    const { service, writes } = setup();
    await expect(service.remove(A, admin)).rejects.toMatchObject({ code: 'LIBRARY_NOT_EMPTY' });
    expect(writes).toEqual([]);
  });

  it('transfere obras e caixa de entrada antes de remover', async () => {
    const { service, writes } = setup();
    await service.remove(A, admin, undefined, B);
    expect(writes.map((w) => `${w.model}.${w.op}`)).toEqual([
      'mediaItem.updateMany',
      'inboxFile.updateMany',
      'inboxFile.updateMany',
      'library.delete',
    ]);
    expect(writes[0]!.args).toEqual({ where: { id: { in: [M] } }, data: { libraryId: B } });
    expect(writes[2]!.args).toEqual({ where: { libraryId: A }, data: { libraryId: B } });
  });

  it('recusa destino igual, invisível ou incompatível', async () => {
    await expect(setup().service.remove(A, admin, undefined, A)).rejects.toMatchObject({
      code: 'INVALID_TRANSFER_TARGET',
    });
    await expect(setup({ visible: [A] }).service.remove(A, admin, undefined, B)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      setup({ target: { type: 'SERIES' } }).service.remove(A, admin, undefined, B),
    ).rejects.toMatchObject({ code: 'LIBRARY_TYPE_MISMATCH' });
  });

  it('a biblioteca de sistema é protegida', async () => {
    const { service, writes } = setup({ source: { isSystem: true }, items: [] });
    await expect(service.remove(A, admin)).rejects.toMatchObject({ code: 'LIBRARY_PROTECTED' });
    await expect(service.update(A, { name: 'Outro' }, admin)).rejects.toMatchObject({ code: 'LIBRARY_PROTECTED' });
    await expect(service.update(A, { type: 'MOVIE' }, admin)).rejects.toMatchObject({ code: 'LIBRARY_PROTECTED' });
    expect(writes).toEqual([]);
  });
});

describe('preferências de envio', () => {
  it('expõe padrões e valores gravados', () => {
    expect(toPreferences(null, 'MINIMAL')).toMatchObject({
      defaultLibraryId: null,
      hideEmptySystemLibrary: false,
      duplicatePolicy: 'REVIEW',
    });
    expect(
      toPreferences({ defaultLibraryId: A, hideEmptySystemLibrary: true, duplicatePolicy: 'SKIP' } as never, 'MINIMAL'),
    ).toMatchObject({ defaultLibraryId: A, hideEmptySystemLibrary: true, duplicatePolicy: 'SKIP' });
  });

  const change = async (body: object, library: object | null = { id: A, isSystem: false }) => {
    const upsert = vi.fn(async ({ update }: { update: Preferences }) => update);
    const prisma = {
      library: { findFirst: async () => library },
      serverSetting: { findUnique: async () => null },
      userPreference: { upsert },
    };
    const controller = new AuthController({} as never, {} as never, {} as never, prisma as never);
    const dto = await validate(UpdatePreferencesDto, body);
    await controller.preferences(dto, { sessionId: 's', user: admin } as never);
    return upsert.mock.calls[0]![0].update;
  };

  it('valida o acesso à biblioteca padrão e guarda sistema como null', async () => {
    await expect(change({ defaultLibraryId: A })).resolves.toMatchObject({ defaultLibraryId: A });
    await expect(change({ defaultLibraryId: null })).resolves.toMatchObject({ defaultLibraryId: null });
    await expect(change({ defaultLibraryId: A }, { id: A, isSystem: true })).resolves.toMatchObject({
      defaultLibraryId: null,
    });
    await expect(change({ defaultLibraryId: A }, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('aceita cada campo isolado e recusa valores inválidos', async () => {
    await expect(change({ hideEmptySystemLibrary: true })).resolves.toMatchObject({ hideEmptySystemLibrary: true });
    await expect(change({ duplicatePolicy: 'SKIP' })).resolves.toMatchObject({ duplicatePolicy: 'SKIP' });
    for (const body of [
      { defaultLibraryId: 'x' },
      { duplicatePolicy: 'DELETE' },
      { duplicatePolicy: null },
      { hideEmptySystemLibrary: 'true' },
      {},
    ]) {
      await expect(validate(UpdatePreferencesDto, body)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });
});
