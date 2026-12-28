import { version } from '../../package.json';

export const DEV_NOTICE =
  'Esta é uma versão de desenvolvimento do Nexora. Algumas funcionalidades podem apresentar instabilidades ou sofrer alterações.';

/** Mesma regra de packages/config: "0.2.0-beta.1" -> "Nexora 0.2.0 Beta". */
export function displayVersion(technical: string): string {
  const [core, pre] = technical.split('-', 2);
  const label = pre?.split('.')[0];
  return ['Nexora', core, label && label.charAt(0).toUpperCase() + label.slice(1)].filter(Boolean).join(' ');
}

/** Usado só quando a API não informa `versionName` (offline ou servidor antigo). */
export const FALLBACK_VERSION_NAME = displayVersion(version);
