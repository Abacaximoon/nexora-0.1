import { describe, expect, it } from 'vitest';
import { buildPayload, firstInvalidStep, STEPS, type SetupData } from './model';

const data: SetupData = {
  language: 'pt-BR',
  serverName: ' Casa ',
  admin: { name: 'Admin', email: 'admin@example.com', password: 'senha-segura-1', confirm: 'senha-segura-1' },
  storage: [{ name: 'Filmes', path: '/media/filmes' }],
  libraries: [
    {
      key: 'a',
      name: 'Meus Vídeos',
      type: 'PERSONAL',
      storagePath: '/media/filmes',
      folderPath: '',
      layout: 'POSTER',
      coverAspect: '2:3',
      autoOrganize: null,
      watchEnabled: false,
    },
  ],
  defaults: { autoOrganize: true, watchEnabled: true },
  transcode: { enabled: true, hardwareAcceleration: 'auto', maxConcurrent: '2' },
  accentColor: '#397BFF',
};

describe('assistente de configuração', () => {
  it('monta o payload sem campos internos', () => {
    const payload = buildPayload(data, false);
    expect(payload.serverName).toBe('Casa');
    expect(payload.admin).not.toHaveProperty('confirm');
    expect(payload.transcode.enabled).toBe(false);
    expect(payload.libraries[0]).toMatchObject({ folderPath: 'meus-videos', autoOrganize: true, watchEnabled: false });
    expect(payload.libraries[0]).not.toHaveProperty('key');
  });

  it('não deixa pular etapas inválidas', () => {
    expect(firstInvalidStep(data, STEPS.length)).toBeNull();
    expect(firstInvalidStep({ ...data, serverName: '' }, STEPS.length)).toBe(1);
    expect(firstInvalidStep({ ...data, storage: [] }, STEPS.length)).toBe(5);
  });
});
