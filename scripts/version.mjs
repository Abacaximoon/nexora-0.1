// A versão do projeto é a do package.json raiz. Este script a replica onde o npm e o Compose
// exigem um valor literal.  Uso: node scripts/version.mjs [--check]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEPENDENCY_KEYS = ['dependencies', 'devDependencies'];

function setVersion(manifest, version) {
  manifest.version = version;
  for (const key of DEPENDENCY_KEYS) {
    for (const name of Object.keys(manifest[key] ?? {})) {
      if (name.startsWith('@nexora/')) manifest[key][name] = version;
    }
  }
}

/** Retorna [arquivo, conteúdo atual, conteúdo esperado] de cada arquivo versionado. */
export function plan(base = root) {
  const read = (file) => readFileSync(join(base, file), 'utf8');
  const { version } = JSON.parse(read('package.json'));
  const json = (file, change) => {
    const current = read(file);
    const data = JSON.parse(current);
    change(data);
    const eol = current.includes('\r\n') ? '\r\n' : '\n';
    return [file, current, `${JSON.stringify(data, null, 2)}\n`.replaceAll('\n', eol)];
  };

  const workspaces = ['apps', 'packages'].flatMap((group) =>
    readdirSync(join(base, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${group}/${entry.name}`),
  );
  const compose = read('compose.yaml');
  const dockge = read('compose.dockge.yaml');
  return [
    ...workspaces.map((dir) => json(`${dir}/package.json`, (data) => setVersion(data, version))),
    json('package-lock.json', (lock) => {
      lock.version = version;
      for (const dir of ['', ...workspaces]) setVersion(lock.packages[dir], version);
    }),
    [
      'compose.yaml',
      compose,
      compose
        .replace(/(x-version: &version )\S+/, `$1${version}`)
        .replace(/(\$\{NEXORA_LOCAL_IMAGE:-nexora:)[^}]+/, `$1${version}`),
    ],
    [
      'compose.dockge.yaml',
      dockge,
      dockge.replace(/(image: ghcr\.io\/abacaximoon\/nexora:)\S+/, `$1v${version}`),
    ],
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const stale = plan().filter(([, current, expected]) => current !== expected);
  if (process.argv.includes('--check')) {
    if (stale.length) {
      console.error(`Versão divergente (rode "npm run version:sync"): ${stale.map(([f]) => f).join(', ')}`);
      process.exitCode = 1;
    }
  } else {
    for (const [file, , expected] of stale) writeFileSync(join(root, file), expected);
    console.log(stale.length ? `Atualizados: ${stale.map(([f]) => f).join(', ')}` : 'Nada a atualizar.');
  }
}
