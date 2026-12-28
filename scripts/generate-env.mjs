// Gera .env a partir de .env.example com segredos aleatórios. Uso: node scripts/generate-env.mjs [--force]
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, '.env');
const force = process.argv.includes('--force');

if (existsSync(target) && !force) {
  console.error('.env já existe; nada foi alterado. Use --force para sobrescrever.');
  console.error('Atenção: trocar a senha do PostgreSQL não altera um volume de banco já criado.');
  process.exit(1);
}

const secret = () => randomBytes(32).toString('hex');
const postgresPassword = secret();
const redisPassword = secret();

const content = readFileSync(join(root, '.env.example'), 'utf8')
  .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${postgresPassword}`)
  .replace(/^REDIS_PASSWORD=.*$/m, `REDIS_PASSWORD=${redisPassword}`)
  .replace(
    /^DATABASE_URL=.*$/m,
    `DATABASE_URL=postgresql://nexora:${postgresPassword}@localhost:5432/nexora?schema=public`,
  )
  .replace(/^REDIS_URL=.*$/m, `REDIS_URL=redis://:${redisPassword}@localhost:6379`);

writeFileSync(target, content, { mode: 0o600 });
console.log('.env criado com segredos aleatórios.');
