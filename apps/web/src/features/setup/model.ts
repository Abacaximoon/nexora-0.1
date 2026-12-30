import { defaultIconFor } from '@/features/libraries/meta';
import { EMAIL_PATTERN, isPasswordValid } from '@/lib/password';
import type { AccentColor, LibraryLayout, LibraryType, MediaRoot, SetupStatus, UiVariant } from '@/lib/types';
import { slugify } from '@/lib/utils';

export const STEPS = {
  account: { label: 'Administrador e servidor', optional: false },
  language: { label: 'Idioma e região', optional: false },
  server: { label: 'Identificação do servidor', optional: false },
  admin: { label: 'Conta administrativa', optional: false },
  directories: { label: 'Diretórios e armazenamento', optional: true },
  libraries: { label: 'Bibliotecas', optional: true },
  organization: { label: 'Organização automática', optional: true },
  metadata: { label: 'Metadados e provedores', optional: false },
  hardware: { label: 'Hardware e aceleração', optional: true },
  transcode: { label: 'Transcodificação', optional: true },
  appearance: { label: 'Aparência', optional: true },
  review: { label: 'Revisão e conclusão', optional: false },
} as const;
export type StepId = keyof typeof STEPS;

export type SetupMode = 'quick' | 'advanced';

export const FLOWS: Record<SetupMode, readonly StepId[]> = {
  quick: ['account', 'directories', 'appearance', 'review'],
  advanced: [
    'language',
    'server',
    'admin',
    'directories',
    'libraries',
    'organization',
    'metadata',
    'hardware',
    'transcode',
    'appearance',
    'review',
  ],
};

export type Language = 'pt-BR' | 'en-US';

export interface DraftLibrary {
  key: string;
  name: string;
  type: LibraryType;
  storagePath: string;
  folderPath: string;
  layout: LibraryLayout;
  coverAspect: string;
  /** null = segue o padrão da etapa de organização. */
  autoOrganize: boolean | null;
  watchEnabled: boolean | null;
}

export interface SetupData {
  language: Language;
  serverName: string;
  admin: { name: string; email: string; password: string; confirm: string };
  storage: { name: string; path: string }[];
  libraries: DraftLibrary[];
  defaults: { autoOrganize: boolean; watchEnabled: boolean };
  /** Autorização para consultar provedores sem chave. null = ainda não escolhido. */
  metadataConsent: boolean | null;
  transcode: { enabled: boolean; hardwareAcceleration: 'auto' | 'none'; maxConcurrent: string };
  accentColor: string;
  uiVariant: UiVariant;
}

export const ACCENTS = [
  { value: '#ECEAE4', label: 'Branco' },
  { value: '#F0A3AE', label: 'Rosa' },
  { value: '#E9B872', label: 'Âmbar' },
  { value: '#8FBCE6', label: 'Azul' },
  { value: '#9CCB9A', label: 'Verde' },
] satisfies { value: AccentColor; label: string }[];

export const MAX_TRANSCODE_SESSIONS = 16;

/** Raízes legíveis detectadas pelo servidor, com nomes únicos. */
export function recommendedStorage(roots: MediaRoot[] = []): SetupData['storage'] {
  const names = new Set<string>();
  return roots
    .filter((root) => root.readable)
    .slice(0, 20)
    .map((root) => {
      let name = root.name.slice(0, 76);
      for (let n = 2; names.has(name.toLowerCase()); n += 1) name = `${root.name.slice(0, 76)} ${n}`;
      names.add(name.toLowerCase());
      return { name, path: root.path };
    });
}

export function recommendedData(status: SetupStatus, language: Language = 'pt-BR'): SetupData {
  const hardware = status.hardware;
  return {
    language,
    serverName: status.serverName || 'Nexora',
    admin: { name: '', email: '', password: '', confirm: '' },
    storage: recommendedStorage(status.availableRoots),
    libraries: [],
    defaults: { autoOrganize: false, watchEnabled: true },
    metadataConsent: null,
    transcode: {
      enabled: hardware?.ffmpeg ?? false,
      hardwareAcceleration: 'auto',
      maxConcurrent: hardware && hardware.cpuCores < 4 ? '1' : '2',
    },
    accentColor: ACCENTS[0]!.value,
    uiVariant: status.defaultUiVariant ?? 'MINIMAL',
  };
}

/** Restaura só os campos da etapa; dados digitados de identificação não têm "recomendado" além do nome do servidor. */
export function restoreStep(step: StepId, data: SetupData, status: SetupStatus): SetupData {
  const recommended = recommendedData(status);
  switch (step) {
    case 'account':
    case 'server':
      return { ...data, serverName: recommended.serverName };
    case 'language':
      return { ...data, language: recommended.language };
    case 'directories':
      return { ...data, storage: recommended.storage };
    case 'libraries':
      return { ...data, libraries: [] };
    case 'organization':
      return { ...data, defaults: recommended.defaults };
    case 'hardware':
      return { ...data, transcode: { ...data.transcode, hardwareAcceleration: recommended.transcode.hardwareAcceleration } };
    case 'transcode':
      return {
        ...data,
        transcode: { ...recommended.transcode, hardwareAcceleration: data.transcode.hardwareAcceleration },
      };
    case 'appearance':
      return { ...data, accentColor: recommended.accentColor, uiVariant: recommended.uiVariant };
    default:
      return data;
  }
}

export type Errors = Record<string, string>;

export function validateStep(step: StepId, data: SetupData): Errors {
  const errors: Errors = {};
  switch (step) {
    case 'account':
      return { ...validateStep('server', data), ...validateStep('admin', data) };
    case 'server':
      if (!data.serverName.trim()) errors.serverName = 'Informe o nome do servidor.';
      break;
    case 'admin': {
      const { name, email, password, confirm } = data.admin;
      if (!name.trim()) errors.name = 'Informe o nome.';
      if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'Informe um e-mail válido.';
      if (!isPasswordValid(password)) errors.password = 'A senha ainda não atende aos requisitos.';
      if (confirm !== password || !confirm) errors.confirm = 'As senhas não conferem.';
      break;
    }
    case 'directories': {
      const names = new Set<string>();
      for (const location of data.storage) {
        const name = location.name.trim().toLowerCase();
        if (!name) errors[`storage:${location.path}`] = 'Dê um nome a este local.';
        else if (names.has(name)) errors[`storage:${location.path}`] = 'Já existe um local com este nome.';
        names.add(name);
      }
      break;
    }
    case 'libraries': {
      const names = new Set<string>();
      for (const library of data.libraries) {
        const name = library.name.trim().toLowerCase();
        if (!name) errors[`name:${library.key}`] = 'Informe o nome da biblioteca.';
        else if (names.has(name)) errors[`name:${library.key}`] = 'Já existe uma biblioteca com este nome.';
        names.add(name);
        if (!data.storage.some((location) => location.path === library.storagePath)) {
          errors[`storagePath:${library.key}`] = 'Escolha um local de armazenamento selecionado.';
        }
        if (library.folderPath.split(/[\\/]/).includes('..')) {
          errors[`folderPath:${library.key}`] = 'A subpasta não pode conter "..".';
        }
      }
      break;
    }
    case 'metadata':
      if (data.metadataConsent === null) errors.metadataConsent = 'Escolha uma das duas opções para continuar.';
      break;
    case 'transcode': {
      const value = Number(data.transcode.maxConcurrent);
      if (data.transcode.enabled && (!Number.isInteger(value) || value < 1 || value > MAX_TRANSCODE_SESSIONS)) {
        errors.maxConcurrent = `Use um número inteiro de 1 a ${MAX_TRANSCODE_SESSIONS}.`;
      }
      break;
    }
  }
  return errors;
}

const isValid = (step: StepId, data: SetupData) => Object.keys(validateStep(step, data)).length === 0;

/**
 * Primeira etapa inválida antes de `target`, para impedir que regras sejam puladas.
 * No modo rápido as bibliotecas (criadas no avançado) também são conferidas, na revisão.
 */
export function firstInvalidStep(data: SetupData, flow: readonly StepId[], target: number): number | null {
  for (let index = 0; index < target; index += 1) {
    if (!isValid(flow[index]!, data)) return index;
  }
  return null;
}

/** Etapas passadas e ainda válidas, em porcentagem do fluxo atual. */
export function progressOf(flow: readonly StepId[], completed: readonly StepId[], data: SetupData) {
  const done = flow.filter((step) => completed.includes(step) && isValid(step, data));
  return { done, percent: Math.round((done.length / flow.length) * 100) };
}

export function buildPayload(data: SetupData, ffmpegAvailable: boolean, flow: readonly StepId[] = FLOWS.advanced) {
  const concurrent = Number(data.transcode.maxConcurrent);
  return {
    language: data.language,
    serverName: data.serverName.trim(),
    admin: {
      name: data.admin.name.trim(),
      email: data.admin.email.trim(),
      password: data.admin.password,
    },
    storageLocations: data.storage.map(({ name, path }) => ({ name: name.trim(), path })),
    libraries: data.libraries.map((library) => ({
      name: library.name.trim(),
      type: library.type,
      storageLocationPath: library.storagePath,
      folderPath: library.folderPath.trim() || slugify(library.name),
      icon: defaultIconFor(library.type),
      layout: library.layout,
      coverAspect: library.coverAspect,
      autoOrganize: library.autoOrganize ?? data.defaults.autoOrganize,
      watchEnabled: library.watchEnabled ?? data.defaults.watchEnabled,
    })),
    transcode: {
      enabled: ffmpegAvailable && data.transcode.enabled,
      hardwareAcceleration: data.transcode.hardwareAcceleration,
      maxConcurrent: Number.isInteger(concurrent) && concurrent >= 1 ? Math.min(concurrent, MAX_TRANSCODE_SESSIONS) : 1,
    },
    // Só vale a escolha feita no fluxo que mostra a tela de autorização.
    metadataConsent: flow.includes('metadata') && data.metadataConsent === true,
    appearance: { accentColor: data.accentColor },
    uiVariant: data.uiVariant,
  };
}
