import { LIBRARY_LAYOUTS, LIBRARY_TYPES, type SetupStatus } from '@/lib/types';
import { FLOWS, recommendedData, STEPS, type DraftLibrary, type SetupData, type SetupMode, type StepId } from './model';

export const DRAFT_KEY = 'nexora.setup.draft';

export interface SetupDraft {
  mode: SetupMode;
  step: StepId;
  completed: StepId[];
  data: SetupData;
}

/** Cópia explícita: a senha (e a confirmação) nunca chegam ao armazenamento. */
export function serializeDraft({ mode, step, completed, data }: SetupDraft): string {
  const { admin, ...rest } = data;
  return JSON.stringify({
    v: 1,
    mode,
    step,
    completed,
    data: { ...rest, admin: { name: admin.name, email: admin.email } },
  });
}

export function saveDraft(draft: SetupDraft) {
  try {
    window.localStorage.setItem(DRAFT_KEY, serializeDraft(draft));
  } catch {
    // armazenamento bloqueado: sem retomada
  }
}

export function clearDraft() {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // armazenamento bloqueado
  }
}

type Unknown = Record<string, unknown>;
const record = (value: unknown): Unknown => (value && typeof value === 'object' ? (value as Unknown) : {});
const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);
const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
const tri = (value: unknown) => (typeof value === 'boolean' ? value : null);
const oneOf = <T extends string>(options: readonly T[], value: unknown, fallback: T) =>
  options.includes(value as T) ? (value as T) : fallback;
const list = (value: unknown) => (Array.isArray(value) ? value.map(record) : []);

/** Lê o rascunho tratando-o como entrada não confiável e conferindo o que o servidor ainda oferece. */
export function loadDraft(status: SetupStatus): SetupDraft | null {
  let raw: Unknown;
  try {
    raw = record(JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? 'null'));
  } catch {
    return null;
  }
  if (raw.v !== 1) return null;

  const base = recommendedData(status);
  const data = record(raw.data);
  const admin = record(data.admin);
  const defaults = record(data.defaults);
  const transcode = record(data.transcode);
  const known = new Set(
    (status.availableRoots ?? []).flatMap((root) => [root, ...root.subdirectories]).map((entry) => entry.path),
  );
  const mode = oneOf(['quick', 'advanced'] as const, raw.mode, 'quick');
  const stepIds = Object.keys(STEPS) as StepId[];

  return {
    mode,
    step: oneOf(FLOWS[mode], raw.step, FLOWS[mode][0]!),
    completed: Array.isArray(raw.completed) ? stepIds.filter((id) => (raw.completed as unknown[]).includes(id)) : [],
    data: {
      language: oneOf(['pt-BR', 'en-US'] as const, data.language, base.language),
      serverName: text(data.serverName, base.serverName),
      admin: { name: text(admin.name, ''), email: text(admin.email, ''), password: '', confirm: '' },
      storage: Array.isArray(data.storage)
        ? list(data.storage)
            .filter((item) => known.has(item.path as string))
            .map((item) => ({ name: text(item.name, ''), path: item.path as string }))
        : base.storage,
      libraries: list(data.libraries).map(
        (item, index): DraftLibrary => ({
          key: text(item.key, `draft-${index}`),
          name: text(item.name, ''),
          type: oneOf(LIBRARY_TYPES, item.type, 'MOVIE'),
          storagePath: text(item.storagePath, ''),
          folderPath: text(item.folderPath, ''),
          layout: oneOf(LIBRARY_LAYOUTS, item.layout, 'POSTER'),
          coverAspect: text(item.coverAspect, '2:3'),
          autoOrganize: tri(item.autoOrganize),
          watchEnabled: tri(item.watchEnabled),
        }),
      ),
      defaults: {
        autoOrganize: flag(defaults.autoOrganize, base.defaults.autoOrganize),
        watchEnabled: flag(defaults.watchEnabled, base.defaults.watchEnabled),
      },
      metadataConsent: tri(data.metadataConsent),
      transcode: {
        enabled: flag(transcode.enabled, base.transcode.enabled),
        hardwareAcceleration: oneOf(['auto', 'none'] as const, transcode.hardwareAcceleration, 'auto'),
        maxConcurrent: text(transcode.maxConcurrent, base.transcode.maxConcurrent),
      },
      accentColor: /^#[0-9a-f]{6}$/i.test(text(data.accentColor, '')) ? (data.accentColor as string) : base.accentColor,
      uiVariant: oneOf(['MINIMAL', 'BETA'] as const, data.uiVariant, base.uiVariant),
    },
  };
}
