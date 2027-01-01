// Regras únicas do conteúdo permitido na imagem de download (usadas na montagem e na verificação).

export const WORKSPACES = {
  '@nexora/api': 'apps/api',
  '@nexora/worker': 'apps/worker',
  '@nexora/shared': 'packages/shared',
  '@nexora/config': 'packages/config',
  '@nexora/database': 'packages/database',
  '@nexora/media': 'packages/media',
  '@nexora/catalog': 'packages/catalog',
};

const DROP_DIRS = new Set(['test', 'tests', '__tests__', 'docs', 'example', 'examples']);
const WEB_FILE = /\.(html|js|css|svg|png|jpe?g|webp|ico|woff2?|webmanifest|json|txt)$/;

/** Item de node_modules que não é necessário para executar. */
export function isDroppedDependency(name, isDirectory) {
  if (isDirectory) return DROP_DIRS.has(name) || (name.startsWith('.') && name !== '.prisma');
  if (/^(licen[cs]e|copying|notice)/i.test(name) && !/\.(map|ts)$/i.test(name)) return false;
  return (
    name.startsWith('.') ||
    /\.(map|ts|mts|cts|tsx|md|markdown|pem|key|log|tsbuildinfo)$/i.test(name) ||
    /^tsconfig.*\.json$/i.test(name) ||
    /^(rollup|vitest)\.config\./i.test(name)
  );
}

/** `rel` é relativo a /app, com "/". Retorna o motivo da rejeição ou null. */
export function rejectAppEntry(rel, type) {
  const parts = rel.split('/');
  const name = parts.at(-1);
  if (parts[0] === 'node_modules') {
    if (parts[1] === 'typescript' || parts[1] === '.bin') return 'ferramenta de desenvolvimento';
    if (parts[1] === '@nexora' && parts.length > 2) {
      return parts.length === 3 && type === 'link' && WORKSPACES[`@nexora/${name}`]
        ? null
        : 'entrada de workspace inesperada';
    }
    if (type === 'link') return 'link inesperado';
    const insideDropped = parts.slice(1, -1).some((part) => isDroppedDependency(part, true));
    if (insideDropped || isDroppedDependency(name, type === 'dir')) return 'arquivo de desenvolvimento';
    return null;
  }
  if (type === 'link') return 'link inesperado';
  if (rel === 'LICENSE' && type === 'file') return null;

  const roots = Object.values(WORKSPACES);
  if (type === 'dir') {
    const allowed =
      ['apps', 'packages', 'apps/web'].includes(rel) ||
      roots.some((root) => rel === root || rel === `${root}/dist` || rel.startsWith(`${root}/dist/`)) ||
      rel === 'apps/web/dist' ||
      rel.startsWith('apps/web/dist/') ||
      /^packages\/database\/prisma(\/migrations(\/\w+)?)?$/.test(rel);
    return allowed ? null : 'pasta fora da lista permitida';
  }
  if (parts.some((part) => part.startsWith('.'))) return 'arquivo oculto';
  if (roots.some((root) => rel === `${root}/package.json`)) return null;
  if (roots.some((root) => rel.startsWith(`${root}/dist/`)) && rel.endsWith('.js')) return null;
  if (rel.startsWith('apps/web/dist/') && WEB_FILE.test(rel)) return null;
  if (/^packages\/database\/prisma\/(schema\.prisma|migrations\/migration_lock\.toml|migrations\/\w+\/migration\.sql)$/.test(rel)) {
    return null;
  }
  return 'arquivo fora da lista permitida';
}

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----\s+[A-Za-z0-9+/=]{40,}/,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{60,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
];

export const hasSecret = (text) => SECRETS.some((pattern) => pattern.test(text));
