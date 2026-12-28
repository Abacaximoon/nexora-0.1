import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Versão técnica (ex.: 0.2.0-beta.1). Replicada do package.json raiz por scripts/version.mjs. */
export const APP_VERSION = (
  JSON.parse(readFileSync(join(__dirname, '../package.json'), 'utf8')) as { version: string }
).version;

/** "0.2.0-beta.1" -> "Nexora 0.2.0 Beta". */
export function displayVersion(version: string): string {
  const [core, pre] = version.split('-', 2);
  const label = pre?.split('.')[0];
  return ['Nexora', core, label && label[0]!.toUpperCase() + label.slice(1)].filter(Boolean).join(' ');
}

export const APP_VERSION_NAME = displayVersion(APP_VERSION);
