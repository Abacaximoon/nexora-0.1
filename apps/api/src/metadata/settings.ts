/** Configurações do motor, saúde dos provedores e erros recentes, numa única linha de `ServerSetting`. */
import type { Prisma, PrismaClient } from '@nexora/database';
import {
  ENGINE_PROVIDERS,
  type EnginePriority,
  type EngineProviderHealth,
  type EngineProviderId,
  type EngineSettings,
  type EngineSettingsUpdate,
} from '@nexora/shared';
import { EngineError, engineError } from './errors';

export const ENGINE_SETTING_KEY = 'metadata.engine';
export const MAX_ENGINE_ERRORS = 20;
/** Falha até este tempo depois de um sucesso é "degradado", não "indisponível". */
const RECENT_SUCCESS_MS = 60 * 60_000;

export interface EngineErrorLog {
  at: string;
  provider: string | null;
  message: string;
}

export interface EngineState extends EngineSettings {
  consentedBy: string | null;
  health: Partial<Record<EngineProviderId, EngineProviderHealth>>;
  lastSyncAt: string | null;
  errors: EngineErrorLog[];
}

export type ProviderOutcome = { ok: true } | { ok: false; error: string; rateLimitedUntil?: string | null };

const BOOLEANS = [
  'fetchEpisodeImages',
  'generateLocalThumbnails',
  'fetchPosters',
  'fetchBanners',
  'autoUpdate',
  'preserveManual',
  'persistentCache',
] as const;
const PRIORITY_KINDS = ['anime', 'series', 'movie'] as const;
const LANGUAGE = /^[a-z]{2}(-[A-Z]{2})?$/;

export function defaultEngineSettings(): EngineSettings {
  return {
    consent: false,
    consentedAt: null,
    autoIdentify: false,
    language: 'pt-BR',
    fallbackLanguage: 'en',
    fetchEpisodeImages: true,
    generateLocalThumbnails: true,
    fetchPosters: true,
    fetchBanners: true,
    autoUpdate: true,
    preserveManual: true,
    persistentCache: true,
    concurrency: 'auto',
    animeGrouping: 'group',
    priority: { anime: ['anilist', 'jikan', 'kitsu'], series: ['wikidata'], movie: ['wikidata'] },
    providers: {
      anilist: { enabled: true },
      jikan: { enabled: true },
      kitsu: { enabled: true },
      wikidata: { enabled: true },
    },
    ready: false,
    updatedAt: null,
  };
}

const isProvider = (value: unknown): value is EngineProviderId =>
  (ENGINE_PROVIDERS as readonly unknown[]).includes(value);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const isConcurrency = (value: unknown): value is number | 'auto' =>
  value === 'auto' || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 4);
const optionalText = (value: unknown) => (typeof value === 'string' ? value : null);

/** Ordem gravada, sem lixo nem repetições; o que faltar dos padrões vai para o fim. */
function order(stored: unknown, defaults: EngineProviderId[]): EngineProviderId[] {
  const known = Array.isArray(stored) ? stored.filter(isProvider) : [];
  return [...new Set([...known, ...defaults])];
}

/** Valor ausente, parcial ou estragado sempre vira um estado completo. */
export function parseEngineState(value: unknown): EngineState {
  const data = record(value);
  const defaults = defaultEngineSettings();
  const consent = data.consent === true;
  const settings: EngineSettings = {
    ...defaults,
    consent,
    consentedAt: consent ? optionalText(data.consentedAt) : null,
    autoIdentify: consent && data.autoIdentify === true,
    ready: consent,
    updatedAt: optionalText(data.updatedAt),
  };
  for (const name of BOOLEANS) {
    if (typeof data[name] === 'boolean') settings[name] = data[name] as boolean;
  }
  for (const name of ['language', 'fallbackLanguage'] as const) {
    const stored = data[name];
    if (typeof stored === 'string' && LANGUAGE.test(stored)) settings[name] = stored;
  }
  if (isConcurrency(data.concurrency)) settings.concurrency = data.concurrency;
  if (data.animeGrouping === 'group' || data.animeGrouping === 'separate') settings.animeGrouping = data.animeGrouping;
  for (const kind of PRIORITY_KINDS) {
    settings.priority[kind] = order(record(data.priority)[kind], defaults.priority[kind]);
  }
  for (const id of ENGINE_PROVIDERS) {
    const enabled = record(record(data.providers)[id]).enabled;
    if (typeof enabled === 'boolean') settings.providers[id] = { enabled };
  }
  return {
    ...settings,
    consentedBy: consent ? optionalText(data.consentedBy) : null,
    health: record(data.health) as EngineState['health'],
    lastSyncAt: optionalText(data.lastSyncAt),
    errors: (Array.isArray(data.errors) ? (data.errors as EngineErrorLog[]) : []).slice(0, MAX_ENGINE_ERRORS),
  };
}

export function publicSettings(state: EngineState): EngineSettings {
  const { consentedBy: _by, health: _health, lastSyncAt: _sync, errors: _errors, ...settings } = state;
  return settings;
}

const invalid = (message: string) => engineError('METADATA_INVALID_INPUT', message);

/** Aplica uma alteração já validando; não toca no banco. */
export function applySettingsUpdate(
  current: EngineState,
  update: EngineSettingsUpdate,
  { actorId = null, now = new Date() }: { actorId?: string | null; now?: Date } = {},
): EngineState {
  const next: EngineState = {
    ...current,
    priority: { ...current.priority },
    providers: { ...current.providers },
  };
  const boolean = (value: unknown, name: string): boolean => {
    if (typeof value !== 'boolean') throw invalid(`O campo "${name}" precisa ser verdadeiro ou falso.`);
    return value;
  };

  for (const name of BOOLEANS) {
    if (update[name] !== undefined) next[name] = boolean(update[name], name);
  }
  for (const name of ['language', 'fallbackLanguage'] as const) {
    const value = update[name];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !LANGUAGE.test(value)) throw invalid('Idioma inválido (ex.: pt-BR, en).');
    next[name] = value;
  }
  if (update.concurrency !== undefined) {
    if (!isConcurrency(update.concurrency)) throw invalid('Concorrência deve ser "auto" ou um número de 1 a 4.');
    next.concurrency = update.concurrency;
  }
  if (update.animeGrouping !== undefined) {
    if (update.animeGrouping !== 'group' && update.animeGrouping !== 'separate') {
      throw invalid('Agrupamento de animes inválido.');
    }
    next.animeGrouping = update.animeGrouping;
  }
  if (update.priority !== undefined) {
    const defaults: EnginePriority = defaultEngineSettings().priority;
    for (const [kind, list] of Object.entries(record(update.priority))) {
      if (list === undefined) continue;
      if (!(PRIORITY_KINDS as readonly string[]).includes(kind)) throw invalid('Tipo de obra desconhecido.');
      if (!Array.isArray(list) || !list.every(isProvider)) throw invalid('A prioridade tem provedor desconhecido.');
      if (new Set(list).size !== list.length) throw invalid('A prioridade tem provedor repetido.');
      const name = kind as keyof EnginePriority;
      next.priority[name] = order(list, [...current.priority[name], ...defaults[name]]);
    }
  }
  if (update.providers !== undefined) {
    for (const [id, value] of Object.entries(record(update.providers))) {
      if (!isProvider(id)) throw invalid('Provedor desconhecido.');
      const enabled = record(value).enabled;
      if (enabled !== undefined) next.providers[id] = { enabled: boolean(enabled, 'enabled') };
    }
  }

  if (update.consent !== undefined) {
    const consent = boolean(update.consent, 'consent');
    if (consent && !current.consent) {
      next.consentedAt = now.toISOString();
      next.consentedBy = actorId;
    }
    if (!consent) {
      next.consentedAt = null;
      next.consentedBy = null;
    }
    next.consent = consent;
  }
  if (update.autoIdentify !== undefined) next.autoIdentify = boolean(update.autoIdentify, 'autoIdentify');
  if (!next.consent) {
    if (update.autoIdentify === true && update.consent !== false) {
      // Erro de validação: 400, com o código que a tela usa para pedir a autorização.
      throw new EngineError('METADATA_CONSENT_REQUIRED', 400, 'Autorize o motor antes de identificar sozinho.');
    }
    next.autoIdentify = false;
  }
  next.ready = next.consent;
  next.updatedAt = now.toISOString();
  return next;
}

export async function readEngineState(db: Pick<Prisma.TransactionClient, 'serverSetting'>): Promise<EngineState> {
  const row = await db.serverSetting.findUnique({ where: { key: ENGINE_SETTING_KEY } });
  return parseEngineState(row?.value);
}

export async function readEngineSettings(db: Pick<Prisma.TransactionClient, 'serverSetting'>): Promise<EngineSettings> {
  return publicSettings(await readEngineState(db));
}

/**
 * Configurações e saúde dividem a mesma linha: uma trava só, para uma gravação não desfazer a outra.
 */
async function mutate(prisma: PrismaClient, change: (state: EngineState) => EngineState): Promise<EngineState> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'nexora.metadata.settings'}))`;
    const next = change(await readEngineState(tx));
    const value = next as unknown as Prisma.InputJsonValue;
    await tx.serverSetting.upsert({
      where: { key: ENGINE_SETTING_KEY },
      create: { key: ENGINE_SETTING_KEY, value },
      update: { value },
    });
    return next;
  });
}

export async function updateEngineSettings(
  prisma: PrismaClient,
  update: EngineSettingsUpdate,
  opts: { actorId?: string | null } = {},
): Promise<EngineSettings> {
  return publicSettings(await mutate(prisma, (state) => applySettingsUpdate(state, update, opts)));
}

/** Nada de endereço, corpo de resposta ou título nos registros. */
const safeMessage = (message: string) =>
  message.replace(/\bhttps?:\/\/\S+/gi, '[endereço omitido]').replace(/\s+/g, ' ').trim().slice(0, 200) ||
  'Falha ao falar com o provedor.';

export function applyProviderOutcome(
  current: EngineState,
  provider: EngineProviderId,
  outcome: ProviderOutcome,
  now = new Date(),
): EngineState {
  const previous = current.health[provider];
  const at = now.toISOString();
  if (outcome.ok) {
    return {
      ...current,
      lastSyncAt: at,
      health: {
        ...current.health,
        [provider]: { provider, state: 'ok', checkedAt: at, lastSuccessAt: at, lastError: null, rateLimitedUntil: null },
      },
    };
  }
  const message = safeMessage(outcome.error);
  const recent =
    previous?.lastSuccessAt != null && now.getTime() - Date.parse(previous.lastSuccessAt) < RECENT_SUCCESS_MS;
  return {
    ...current,
    health: {
      ...current.health,
      [provider]: {
        provider,
        state: recent || outcome.rateLimitedUntil ? 'degraded' : 'unavailable',
        checkedAt: at,
        lastSuccessAt: previous?.lastSuccessAt ?? null,
        lastError: message,
        rateLimitedUntil: outcome.rateLimitedUntil ?? null,
      },
    },
    errors: [{ at, provider, message }, ...current.errors].slice(0, MAX_ENGINE_ERRORS),
  };
}

export async function recordProviderHealth(
  prisma: PrismaClient,
  provider: EngineProviderId,
  outcome: ProviderOutcome,
): Promise<void> {
  await mutate(prisma, (state) => applyProviderOutcome(state, provider, outcome));
}
