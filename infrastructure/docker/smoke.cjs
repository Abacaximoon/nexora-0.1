/* eslint-disable @typescript-eslint/no-require-imports */
// Executado dentro da imagem (node - < smoke.cjs, em /app): links, dependências, nativos e Prisma.
const { createRequire } = require('node:module');
const { join } = require('node:path');

(async () => {
  for (const app of ['api', 'worker']) {
    const manifest = join(process.cwd(), 'apps', app, 'package.json');
    const load = createRequire(manifest);
    for (const name of Object.keys(require(manifest).dependencies)) load(name);
  }
  const load = createRequire(join(process.cwd(), 'apps/api/package.json'));
  const argon2 = load('argon2');
  const sample = 'valor-sintetico-de-teste';
  if (!(await argon2.verify(await argon2.hash(sample), sample))) throw new Error('argon2 falhou');
  const { PrismaClient } = load('@nexora/database');
  await new PrismaClient().$disconnect();
  console.log('smoke ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
