// Executa um script npm em workspaces que podem ainda não existir (ou não ter o script).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const [script, ...dirs] = process.argv.slice(2);

for (const dir of dirs) {
  const manifest = `${dir}/package.json`;
  if (!existsSync(manifest)) continue;
  if (!JSON.parse(readFileSync(manifest, 'utf8')).scripts?.[script]) continue;
  const result = spawnSync(`npm run ${script} -w ${dir}`, { stdio: 'inherit', shell: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
