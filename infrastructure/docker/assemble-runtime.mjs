// Roda só em estágios de build. Uso:
//   node assemble-runtime.mjs app <saida>   copia a lista permitida do projeto já compilado (cwd)
//   node assemble-runtime.mjs prune         limpa o node_modules de produção (cwd)
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isDroppedDependency, WORKSPACES } from './runtime-rules.mjs';

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
}

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    if (!entry.isFile()) throw new Error(`Entrada não suportada: ${path}`);
    return [path];
  });
}

function assembleApp(out) {
  for (const root of Object.values(WORKSPACES)) {
    const { name, version, main, dependencies } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
    mkdirSync(join(out, root), { recursive: true });
    // Sem scripts nem devDependencies.
    writeFileSync(join(out, root, 'package.json'), JSON.stringify({ name, version, private: true, main, dependencies }));
    const compiled = files(`${root}/dist`).filter((file) => file.endsWith('.js'));
    if (!compiled.length) throw new Error(`Sem JavaScript compilado em ${root}/dist.`);
    for (const file of compiled) copy(file, join(out, file));
  }
  for (const file of files('apps/web/dist')) {
    if (!file.endsWith('.map')) copy(file, join(out, file));
  }
  const prisma = 'packages/database/prisma';
  copy(`${prisma}/schema.prisma`, join(out, prisma, 'schema.prisma'));
  for (const file of files(`${prisma}/migrations`)) {
    if (/(migration\.sql|migration_lock\.toml)$/.test(file)) copy(file, join(out, file));
  }
}

function prune(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (isDroppedDependency(entry.name, entry.isDirectory())) rmSync(path, { recursive: true, force: true });
    else if (entry.isDirectory()) prune(path);
  }
}

const [mode, out] = process.argv.slice(2);
if (mode === 'app' && out) {
  assembleApp(resolve(out));
} else if (mode === 'prune') {
  for (const path of ['node_modules/typescript', 'node_modules/.bin']) rmSync(path, { recursive: true, force: true });
  prune('node_modules');
} else {
  throw new Error('Uso: assemble-runtime.mjs app <saida> | prune');
}
