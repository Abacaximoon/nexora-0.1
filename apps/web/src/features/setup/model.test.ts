import { afterEach, describe, expect, it } from 'vitest';
import type { SetupStatus } from '@/lib/types';
import { DRAFT_KEY, loadDraft, saveDraft } from './draft';
import { buildPayload, firstInvalidStep, FLOWS, progressOf, recommendedData, restoreStep, type SetupData } from './model';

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
  metadataConsent: true,
  transcode: { enabled: true, hardwareAcceleration: 'auto', maxConcurrent: '2' },
  accentColor: '#397BFF',
  uiVariant: 'BETA',
};

/** Fixture sintética de GET /api/setup/status. */
const status: SetupStatus = {
  needsSetup: true,
  serverName: 'Nexora',
  language: 'pt-BR',
  version: '0.2.0-beta.1',
  versionName: 'Nexora 0.2.0 Beta',
  defaultUiVariant: 'MINIMAL',
  availableRoots: [
    {
      name: 'Filmes',
      path: '/media/filmes',
      readable: true,
      writable: true,
      readOnly: false,
      totalBytes: null,
      freeBytes: null,
      subdirectories: [],
    },
  ],
};

afterEach(() => window.localStorage.clear());

describe('assistente de configuração', () => {
  it('monta o payload sem campos internos', () => {
    const payload = buildPayload(data, false);
    expect(payload.serverName).toBe('Casa');
    expect(payload.uiVariant).toBe('BETA');
    expect(payload.admin).not.toHaveProperty('confirm');
    expect(payload.transcode.enabled).toBe(false);
    expect(payload.libraries[0]).toMatchObject({ folderPath: 'meus-videos', autoOrganize: true, watchEnabled: false });
    expect(payload.libraries[0]).not.toHaveProperty('key');
  });

  it('envia a autorização só quando escolhida num fluxo que a mostra', () => {
    expect(buildPayload(data, false).metadataConsent).toBe(true);
    expect(buildPayload({ ...data, metadataConsent: false }, false).metadataConsent).toBe(false);
    expect(buildPayload({ ...data, metadataConsent: null }, false).metadataConsent).toBe(false);
    expect(buildPayload(data, false, FLOWS.quick).metadataConsent).toBe(false);
  });

  it('exige a escolha de compartilhamento, sem escolha recomendada', () => {
    const flow = FLOWS.advanced;
    expect(recommendedData(status).metadataConsent).toBeNull();
    expect(firstInvalidStep({ ...data, metadataConsent: null }, flow, flow.length)).toBe(flow.indexOf('metadata'));
    expect(firstInvalidStep({ ...data, metadataConsent: false }, flow, flow.length)).toBeNull();
  });

  it('organiza o modo avançado em onze etapas e o rápido sem as técnicas', () => {
    expect(FLOWS.advanced).toHaveLength(11);
    expect(FLOWS.quick).toEqual(['account', 'directories', 'appearance', 'review']);
  });

  it('não deixa pular etapas inválidas', () => {
    const flow = FLOWS.advanced;
    expect(firstInvalidStep(data, flow, flow.length)).toBeNull();
    expect(firstInvalidStep({ ...data, serverName: '' }, flow, flow.length)).toBe(1);
    expect(firstInvalidStep({ ...data, storage: [] }, flow, flow.length)).toBe(flow.indexOf('libraries'));
  });

  it('calcula o progresso só com etapas concluídas e ainda válidas', () => {
    expect(progressOf(FLOWS.quick, [], data).percent).toBe(0);
    expect(progressOf(FLOWS.quick, ['account', 'directories'], data).percent).toBe(50);
    expect(progressOf(FLOWS.quick, ['account', 'directories'], { ...data, serverName: '' }).percent).toBe(25);
  });

  it('usa e restaura os valores recomendados pelo servidor', () => {
    const recommended = recommendedData(status);
    expect(recommended.storage).toEqual([{ name: 'Filmes', path: '/media/filmes' }]);
    expect(restoreStep('appearance', data, status).uiVariant).toBe('MINIMAL');
    expect(restoreStep('directories', { ...data, storage: [] }, status).storage).toEqual(recommended.storage);
  });
});

describe('rascunho do assistente', () => {
  const draft = { mode: 'advanced', step: 'libraries', completed: ['language', 'server', 'admin'], data } as const;

  it('nunca grava a senha e a devolve vazia', () => {
    saveDraft({ ...draft, completed: [...draft.completed] });
    const raw = window.localStorage.getItem(DRAFT_KEY)!;
    expect(raw).not.toContain('senha-segura-1');
    expect(raw).not.toContain('password');
    expect(raw).not.toContain('confirm');
    const loaded = loadDraft(status)!;
    expect(loaded.data.admin).toEqual({ name: 'Admin', email: 'admin@example.com', password: '', confirm: '' });
    expect(loaded.step).toBe('libraries');
    expect(loaded.data.libraries).toEqual(data.libraries);
    expect(loaded.data.metadataConsent).toBe(true);
    // Sem senha, a retomada volta para a conta.
    expect(firstInvalidStep(loaded.data, FLOWS.advanced, 4)).toBe(2);
  });

  it('ignora conteúdo corrompido e pastas que o servidor não oferece mais', () => {
    window.localStorage.setItem(DRAFT_KEY, 'não é json');
    expect(loadDraft(status)).toBeNull();
    saveDraft({ ...draft, completed: [], data: { ...data, storage: [{ name: 'Antigo', path: '/sumiu' }] } });
    expect(loadDraft(status)!.data.storage).toEqual([]);
  });
});
