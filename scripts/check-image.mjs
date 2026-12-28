// Inspeciona TODAS as camadas da imagem (inclusive arquivos apagados depois).
// Uso: docker save IMAGEM -o img.tar; tar -xf img.tar -C DIR; node scripts/check-image.mjs DIR
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasSecret, rejectAppEntry, WORKSPACES } from '../infrastructure/docker/runtime-rules.mjs';

/** Retorna a lista de problemas de uma árvore /app (ou do pedaço dela presente numa camada). */
export function checkTree(appDir) {
  const problems = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const type = entry.isSymbolicLink() ? 'link' : entry.isDirectory() ? 'dir' : entry.isFile() ? 'file' : 'other';
      const reason = type === 'other' ? 'tipo de arquivo inesperado' : rejectAppEntry(rel, type);
      if (reason) problems.push(`${rel}: ${reason}`);
      else if (type === 'dir') walk(path, rel);
      else if (type === 'link') {
        const expected = resolve(appDir, WORKSPACES[`@nexora/${entry.name}`]);
        if (resolve(dirname(path), readlinkSync(path)) !== expected) problems.push(`${rel}: destino do link incorreto`);
      } else if (hasSecret(readFileSync(path, 'latin1'))) problems.push(`${rel}: possível segredo`);
    }
  };
  walk(resolve(appDir), '');
  return problems;
}

export function checkImage(dir) {
  const [image] = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const config = JSON.parse(readFileSync(join(dir, image.Config), 'utf8'));
  const problems = (config.config?.Env ?? [])
    .map((entry) => entry.split('=')[0])
    .filter((name) => /PASSWORD|TOKEN|SECRET|DATABASE_URL|REDIS_URL/i.test(name))
    .map((name) => `variável sensível na configuração: ${name}`);
  if (hasSecret(JSON.stringify(config))) problems.push('possível segredo na configuração da imagem');

  let appLayers = 0;
  for (const layer of image.Layers) {
    const archive = resolve(dir, layer);
    const members = execFileSync('tar', ['-tf', archive], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
      .split('\n')
      .filter((name) => /^(\.\/)?app\/./.test(name));
    if (!members.length) continue;
    appLayers++;
    const out = mkdtempSync(join(tmpdir(), 'layer-'));
    try {
      // Lista em arquivo: funciona no GNU tar e no bsdtar.
      const list = join(out, 'members.txt');
      writeFileSync(list, `${members.map((name) => name.trimEnd()).join('\n')}\n`);
      execFileSync('tar', ['-xf', archive, '-C', out, '--no-recursion', '-T', list]);
      problems.push(...checkTree(join(out, 'app')));
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }
  if (!appLayers) problems.push('nenhuma camada com /app encontrada');
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [target, mode] = process.argv.slice(2);
  const problems = mode === '--tree' ? checkTree(target) : checkImage(target);
  if (problems.length) {
    console.error(`Imagem reprovada (${problems.length}):\n${problems.slice(0, 50).join('\n')}`);
    process.exitCode = 1;
  } else console.log('Conteúdo aprovado.');
}
