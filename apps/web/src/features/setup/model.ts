import { defaultIconFor } from '@/features/libraries/meta';
import { EMAIL_PATTERN, isPasswordValid } from '@/lib/password';
import type { LibraryLayout, LibraryType } from '@/lib/types';
import { slugify } from '@/lib/utils';

export const STEPS = [
  { id: 'language', label: 'Idioma' },
  { id: 'server', label: 'Servidor' },
  { id: 'admin', label: 'Administrador' },
  { id: 'directories', label: 'Diretórios' },
  { id: 'storage', label: 'Armazenamento' },
  { id: 'libraries', label: 'Bibliotecas' },
  { id: 'organization', label: 'Organização' },
  { id: 'metadata', label: 'Metadados' },
  { id: 'hardware', label: 'Hardware' },
  { id: 'transcode', label: 'Transcodificação' },
  { id: 'appearance', label: 'Aparência' },
  { id: 'review', label: 'Revisão' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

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
  transcode: { enabled: boolean; hardwareAcceleration: 'auto' | 'none'; maxConcurrent: string };
  accentColor: string;
}

export const ACCENTS = [
  { value: '#397BFF', label: 'Azul Nexora' },
  { value: '#895CFF', label: 'Roxo' },
  { value: '#5F6CFF', label: 'Índigo' },
  { value: '#32D296', label: 'Verde' },
];

export const MAX_TRANSCODE_SESSIONS = 16;

export type Errors = Record<string, string>;

export function validateStep(step: StepId, data: SetupData): Errors {
  const errors: Errors = {};
  switch (step) {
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

/** Primeira etapa inválida antes de `target`, para impedir que regras sejam puladas. */
export function firstInvalidStep(data: SetupData, target: number): number | null {
  for (let index = 0; index < target; index += 1) {
    if (Object.keys(validateStep(STEPS[index]!.id, data)).length > 0) return index;
  }
  return null;
}

export function buildPayload(data: SetupData, ffmpegAvailable: boolean) {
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
    appearance: { accentColor: data.accentColor },
  };
}
