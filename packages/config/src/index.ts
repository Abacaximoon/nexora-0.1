import { existsSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';

export * from './version';

export interface AppEnv {
  nodeEnv: string;
  /** Endereco em que a API escuta. */
  host: string;
  port: number;
  databaseUrl: string;
  redisUrl: string;
  mediaRoots: string[];
  publicUrl: string | null;
  cookieSecure: boolean;
  sessionTtlDays: number;
  corsOrigins: string[];
  trustProxy: number;
  uploadsDir: string;
  /** Arquivos derivados e descartáveis (ex.: miniaturas geradas dos próprios vídeos). */
  cacheDir: string;
  maxUploadBytes: number;
  uploadExpiryDays: number;
  ffmpegPath: string;
  ffprobePath: string;
  workerConcurrency: number;
  uploadReserveBytes: number;
  argon2Concurrency: number;
  requestTimeoutSeconds: number;
  jobRetentionDays: number;
  /**
   * Modo de teste: permite "Pular configuração" no assistente, criando um administrador com senha
   * aleatória. `NEXORA_SETUP_SKIP` aceita `true` ou `false`; ausente, vale `true` fora de produção e
   * `false` com `NODE_ENV=production`. Não habilitar em servidor exposto.
   */
  setupSkip: boolean;
  /**
   * Código exigido para concluir a configuração inicial: `auto` gera um e o mostra no log, um texto é
   * usado como está e null dispensa. `NEXORA_SETUP_CODE` ausente: `auto` quando a API escuta fora do
   * loopback, para que ninguém da rede crie o administrador antes do dono.
   */
  setupCode: string | null;
  /** Swagger e /api/openapi.json. `NEXORA_API_DOCS` ausente: só fora de produção. */
  apiDocs: boolean;
  /** Bytes que cada usuário, exceto administradores, pode enviar em 24 h; 0 = sem limite. */
  userDailyUploadBytes: number;
  /** Configuração persistente que não vai para o banco (ex.: chave que cifra a credencial do TMDB). */
  configDir: string;
  /** Credencial do TMDB definida no servidor; vence a salva no painel. Nunca registrar. */
  tmdbCredential: string | null;
  /** Simulador do TMDB em testes: só fora de produção e só em loopback. */
  tmdbTestUrl: string | null;
  /** Simulador do TVmaze em testes: só fora de produção e só em loopback. */
  tvmazeTestUrl: string | null;
  /** Simuladores dos provedores do motor de metadados em testes: mesmas regras de loopback. */
  metadataTestUrls: MetadataTestUrls;
}

const METADATA_TEST_PROVIDERS = ['anilist', 'kitsu', 'jikan', 'wikidata'] as const;
export type MetadataTestUrls = Partial<Record<(typeof METADATA_TEST_PROVIDERS)[number], string>>;

/** `http://127.x.x.x:porta`, sem usuário, senha, caminho, consulta nem fragmento; null se não for. */
function loopbackOrigin(value: unknown): string | null {
  if (typeof value !== 'string' || !/^http:\/\/127(\.\d{1,3}){3}:\d{1,5}\/?$/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.hostname.startsWith('127.') ? url.origin : null;
  } catch {
    return null;
  }
}

/** Token de leitura (JWT) ou chave v3 (32 hexadecimais). */
export function tmdbCredentialType(value: string): 'token' | 'key' | null {
  if (/^[0-9a-f]{32}$/i.test(value)) return 'key';
  return value.length <= 2000 && /^eyJ[\w-]+\.[\w-]+\.[\w-]+$|^[\w-]{16,}\.[\w-]{16,}\.[\w-]{16,}$/.test(value)
    ? 'token'
    : null;
}

/** Raiz do repositório (ou /app na imagem): base para caminhos relativos, igual na API e no worker. */
const PROJECT_ROOT = path.resolve(__dirname, '../../..');

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Docker e Podman criam estes arquivos; dentro deles a porta so e acessivel se publicada. */
const inContainer = (): boolean => existsSync('/.dockerenv') || existsSync('/run/.containerenv');

export function loadEnv(
  source: Record<string, string | undefined> = process.env,
  container: boolean = inContainer(),
): AppEnv {
  const problems: string[] = [];

  const integer = (name: string, fallback: number, min: number, max: number): number => {
    const raw = source[name]?.trim();
    if (!raw) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      problems.push(`${name} deve ser um inteiro entre ${min} e ${max}`);
      return fallback;
    }
    return value;
  };

  const origin = (name: string, value: string): string => {
    try {
      const url = new URL(value);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin;
    } catch {
      // tratado abaixo
    }
    problems.push(`${name} contém uma URL inválida (use http:// ou https://)`);
    return '';
  };

  const databaseUrl = source.DATABASE_URL?.trim() ?? '';
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    problems.push('DATABASE_URL é obrigatória e deve começar com postgresql://');
  }
  const redisUrl = source.REDIS_URL?.trim() || 'redis://localhost:6379';
  if (!/^rediss?:\/\//.test(redisUrl)) problems.push('REDIS_URL deve começar com redis://');

  const publicRaw = source.NEXORA_PUBLIC_URL?.trim();
  const publicUrl = publicRaw ? origin('NEXORA_PUBLIC_URL', publicRaw) : null;
  const mediaRoots = list(source.NEXORA_MEDIA_ROOTS);

  const host = source.NEXORA_HOST?.trim() || (container ? '0.0.0.0' : '127.0.0.1');
  if (!isIP(host) && host !== 'localhost') problems.push('NEXORA_HOST deve ser um endereço IP ou localhost');

  const nodeEnv = source.NODE_ENV?.trim() || 'development';
  const flag = (name: string, fallback: boolean): boolean => {
    const raw = source[name]?.trim().toLowerCase();
    if (!raw) return fallback;
    if (raw !== 'true' && raw !== 'false') problems.push(`${name} deve ser true ou false`);
    return raw === 'true';
  };

  const tmdbCredential = source.NEXORA_TMDB_CREDENTIAL?.trim() || null;
  if (tmdbCredential && !tmdbCredentialType(tmdbCredential)) {
    problems.push('NEXORA_TMDB_CREDENTIAL não é uma chave v3 nem um token de leitura do TMDB');
  }
  // Simuladores dos testes: nunca podem apontar para fora desta máquina.
  const loopback = (name: string) => {
    const value = source[name]?.trim() || null;
    if (value && (nodeEnv === 'production' || !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(value))) {
      problems.push(`${name} só vale fora de produção, em loopback (http://127.0.0.1:porta)`);
    }
    return value;
  };
  const tmdbTestUrl = loopback('NEXORA_TMDB_TEST_URL');
  const tvmazeTestUrl = loopback('NEXORA_TVMAZE_TEST_URL');

  // O valor nunca é repetido na mensagem de erro.
  const metadataTestUrls: MetadataTestUrls = {};
  const metadataRaw = source.NEXORA_METADATA_TEST_URLS?.trim();
  if (metadataRaw) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(metadataRaw);
    } catch {
      // tratado abaixo
    }
    const entries = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? Object.entries(parsed) : null;
    let valid = nodeEnv !== 'production' && entries !== null;
    for (const [name, value] of entries ?? []) {
      const provider = METADATA_TEST_PROVIDERS.find((id) => id === name);
      const origin = loopbackOrigin(value);
      if (provider && origin) metadataTestUrls[provider] = origin;
      else valid = false;
    }
    if (!valid) {
      problems.push('NEXORA_METADATA_TEST_URLS só vale fora de produção, com JSON de URLs em loopback (http://127.0.0.1:porta)');
    }
  }

  const loopbackHost = host === 'localhost' || host === '::1' || /^127\./.test(host);
  const codeRaw = source.NEXORA_SETUP_CODE?.trim() ?? '';
  const setupCode = /^off$/i.test(codeRaw) ? null : codeRaw || (loopbackHost ? null : 'auto');
  if (setupCode && setupCode !== 'auto' && setupCode.replace(/[^a-z0-9]/gi, '').length < 8) {
    problems.push('NEXORA_SETUP_CODE deve ter ao menos 8 letras ou números (ou "off")');
  }

  const env: AppEnv = {
    nodeEnv,
    host,
    port: integer('NEXORA_PORT', 8585, 1, 65535),
    databaseUrl,
    redisUrl,
    mediaRoots: mediaRoots.length ? mediaRoots : ['/media'],
    publicUrl,
    cookieSecure: source.COOKIE_SECURE === 'true' || Boolean(publicUrl?.startsWith('https:')),
    sessionTtlDays: integer('SESSION_TTL_DAYS', 30, 1, 365),
    corsOrigins: list(source.CORS_ORIGINS).map((value) => origin('CORS_ORIGINS', value)),
    trustProxy: integer('TRUST_PROXY', 0, 0, 10),
    uploadsDir: path.resolve(PROJECT_ROOT, source.NEXORA_UPLOADS_DIR?.trim() || 'data/uploads'),
    cacheDir: path.resolve(PROJECT_ROOT, source.NEXORA_CACHE_DIR?.trim() || 'data/cache'),
    maxUploadBytes: integer('NEXORA_MAX_UPLOAD_BYTES', 200 * 1024 ** 3, 1, Number.MAX_SAFE_INTEGER),
    uploadExpiryDays: integer('NEXORA_UPLOAD_EXPIRY_DAYS', 7, 1, 90),
    ffmpegPath: source.FFMPEG_PATH?.trim() || 'ffmpeg',
    ffprobePath: source.FFPROBE_PATH?.trim() || 'ffprobe',
    workerConcurrency: integer('WORKER_CONCURRENCY', 2, 1, 8),
    uploadReserveBytes: integer('NEXORA_UPLOAD_RESERVE_BYTES', 512 * 1024 ** 2, 0, Number.MAX_SAFE_INTEGER),
    argon2Concurrency: integer('ARGON2_CONCURRENCY', 2, 1, 8),
    requestTimeoutSeconds: integer('NEXORA_REQUEST_TIMEOUT_SECONDS', 6 * 3600, 60, 7 * 86_400),
    jobRetentionDays: integer('NEXORA_JOB_RETENTION_DAYS', 30, 1, 3650),
    setupSkip: flag('NEXORA_SETUP_SKIP', nodeEnv !== 'production'),
    setupCode,
    apiDocs: flag('NEXORA_API_DOCS', nodeEnv !== 'production'),
    userDailyUploadBytes: integer('NEXORA_USER_DAILY_UPLOAD_BYTES', 500 * 1024 ** 3, 0, Number.MAX_SAFE_INTEGER),
    configDir: path.resolve(PROJECT_ROOT, source.NEXORA_CONFIG_DIR?.trim() || 'data/config'),
    tmdbCredential,
    tmdbTestUrl,
    tvmazeTestUrl,
    metadataTestUrls,
  };

  if (problems.length) throw new Error(`Configuração inválida:\n- ${problems.join('\n- ')}`);
  return env;
}
