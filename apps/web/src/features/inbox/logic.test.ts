import { describe, expect, it } from 'vitest';
import { commitPayload, formFrom, patchPayload, validate, type InboxItem } from './logic';

const item = (patch: Partial<InboxItem> = {}): InboxItem => ({
  id: 'i1',
  fileName: 'a.mkv',
  relativePath: 'a.mkv',
  bytes: 1,
  status: 'NEEDS_REVIEW',
  canEdit: true,
  canDecide: true,
  canRestore: false,
  source: 'UPLOAD',
  libraryId: 'lib',
  libraryName: 'Filmes',
  uploadSessionId: 'u',
  mediaItemId: null,
  probeAvailable: false,
  previewAvailable: true,
  suggestion: { type: 'MOVIE', title: ' Duna ', year: 2021, seasonNumber: null, episodeNumber: null },
  error: null,
  createdAt: '',
  updatedAt: '',
  ...patch,
});

describe('payload da caixa de entrada', () => {
  it('não envia temporada nem episódio para filme', () => {
    const form = { ...formFrom(item()), season: '1', episode: '2', absolute: '3' };
    expect(commitPayload(form)).toEqual({
      type: 'MOVIE',
      title: 'Duna',
      year: 2021,
      libraryId: 'lib',
      organize: true,
      keepOriginalName: false,
    });
  });

  it('envia números de série e preserva o arquivo de disco por padrão', () => {
    const form = {
      ...formFrom(item({ source: 'STORAGE', suggestion: { type: 'SERIES', title: 'X' } })),
      season: '0',
      episode: '3',
      versionLabel: ' 1080p ',
    };
    expect(commitPayload(form)).toEqual({
      type: 'SERIES',
      title: 'X',
      libraryId: 'lib',
      seasonNumber: 0,
      episodeNumber: 3,
      organize: false,
      versionLabel: '1080p',
    });
  });

  it('exige os obrigatórios só na importação', () => {
    const form = { ...formFrom(item({ libraryId: null, suggestion: { type: 'SERIES' } })), episode: '0' };
    expect(Object.keys(validate(form, 'save'))).toEqual(['episode']);
    expect(Object.keys(validate(form, 'commit')).sort()).toEqual(['episode', 'libraryId', 'season', 'title']);
    expect(patchPayload({ ...form, episode: '' })).toEqual({ suggestion: { type: 'SERIES' } });
  });
});
