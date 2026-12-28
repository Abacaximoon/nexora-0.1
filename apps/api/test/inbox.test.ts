import 'reflect-metadata';
import { updateOpenInbox } from '@nexora/catalog';
import { describe, expect, it, vi } from 'vitest';
import { InboxService } from '../src/inbox/inbox.service';
import { foldersOverlap } from '../src/libraries/library.writer';

const user = (role: string, permissions: string[], id = 'u1') =>
  ({ id, role: { id: 'r', name: role }, permissions }) as never;

const uploadRow = (ownerId: string, extra: object = {}) => ({
  id: 'i',
  status: 'NEEDS_REVIEW',
  libraryId: null,
  uploadSessionId: 's',
  uploadSession: { userId: ownerId, finalPath: null },
  storageLocation: null,
  ...extra,
});

function service(row: object) {
  const findFirst = vi.fn(async () => row);
  const updateMany = vi.fn(async () => ({ count: 0 }));
  const inbox = new InboxService(
    { inboxFile: { findFirst, updateMany }, library: { findFirst: async () => ({ id: 'l' }) } } as never,
    {} as never,
    {} as never,
    { record: vi.fn() } as never,
    { uploadsDir: '.' } as never,
    {} as never,
  );
  return { inbox, findFirst, updateMany };
}

const commit = { libraryId: 'l', title: 'x' } as never;

describe('permissões da caixa de entrada', () => {
  it.each([
    ['dono sem edit_metadata', user('User', ['media.upload']), 'u1'],
    ['editor sobre upload alheio', user('Content Manager', ['media.upload', 'media.edit_metadata']), 'outro'],
  ])('%s não importa nem ignora', async (_label, actor, owner) => {
    const { inbox, updateMany } = service(uploadRow(owner));
    await expect(inbox.commit('i', commit, actor)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(inbox.ignore('i', actor)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(inbox.restore('i', actor)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('a consulta de um editor não inclui uploads alheios', async () => {
    const { inbox, findFirst } = service(uploadRow('u1'));
    await inbox.reprocess('i', user('Content Manager', [])).catch(() => undefined);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'i', uploadSession: { userId: 'u1' } } }),
    );
    await inbox.reprocess('i', user('Content Manager', ['media.edit_metadata'])).catch(() => undefined);
    const where = (findFirst.mock.lastCall as unknown as [{ where: { OR: object[] } }])[0].where;
    expect(where.OR).toEqual([{ uploadSession: { userId: 'u1' } }, expect.objectContaining({ uploadSessionId: null })]);
  });

  it('PATCH e ignore respondem 409 se o item foi encerrado por outro processo', async () => {
    const admin = user('Administrator', []);
    const editor = user('Content Manager', ['media.edit_metadata']);
    const { inbox } = service(uploadRow('u1'));
    await expect(inbox.update('i', { title: 'x' }, editor)).rejects.toMatchObject({ code: 'INBOX_CLOSED' });
    await expect(inbox.ignore('i', admin)).rejects.toMatchObject({ code: 'INBOX_CLOSED' });
  });

  it('só atualiza item que continua aberto', async () => {
    const updateMany = vi.fn(async () => ({ count: 0 }));
    await expect(updateOpenInbox({ inboxFile: { updateMany } } as never, 'i', {})).resolves.toBe(false);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'i', status: { notIn: ['IMPORTED', 'IGNORED'] } },
      data: {},
    });
  });
});

describe('flags expostas ao frontend', () => {
  const row = (extra: object = {}) =>
    uploadRow('u1', {
      relativePath: 'a.mp4',
      originalFilename: 'a.mp4',
      bytes: 1n,
      suggestion: null,
      probe: null,
      library: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...extra,
    });
  const flags = async (actor: never, extra?: object) => {
    const { canEdit, canDecide, canRestore } = await service(row(extra)).inbox.get('i', actor);
    return { canEdit, canDecide, canRestore };
  };
  const editor = user('Content Manager', ['media.upload', 'media.edit_metadata']);

  it('dono sem edit_metadata edita a sugestão, mas não decide', async () => {
    await expect(flags(user('User', ['media.upload']), { status: 'IGNORED' })).resolves.toEqual({
      canEdit: true,
      canDecide: false,
      canRestore: false,
    });
  });

  it('canRestore só em item ignorado', async () => {
    await expect(flags(editor)).resolves.toMatchObject({ canDecide: true, canRestore: false });
    await expect(flags(editor, { status: 'IGNORED' })).resolves.toMatchObject({ canRestore: true });
  });

  it('sem acesso à biblioteca do item não decide', async () => {
    const hidden = { status: 'IGNORED', libraryId: 'l', library: { name: 'L', access: [] } };
    await expect(flags(editor, hidden)).resolves.toMatchObject({ canDecide: false, canRestore: false });
    await expect(flags(user('Administrator', []), hidden)).resolves.toMatchObject({ canRestore: true });
  });
});

describe('pastas de bibliotecas', () => {
  const folder = (relativePath: string, storageLocationId = 'a') => ({ storageLocationId, relativePath });

  it.each([
    ['filmes', 'filmes', true],
    ['filmes', 'filmes/4k', true],
    ['', 'series', true],
    ['filmes', 'filmes-4k', false],
    ['filmes', 'series', false],
  ])('%s x %s', (a, b, overlap) => {
    expect(foldersOverlap(folder(a), folder(b))).toBe(overlap);
    expect(foldersOverlap(folder(b), folder(a))).toBe(overlap);
  });

  it('locais diferentes não conflitam', () => {
    expect(foldersOverlap(folder('', 'a'), folder('', 'b'))).toBe(false);
  });
});
