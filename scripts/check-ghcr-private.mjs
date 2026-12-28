// Guarda do publish-ghcr.yml: falha (fechado) se o repositório ou o pacote GHCR não forem privados.
// Uso: node scripts/check-ghcr-private.mjs pre|post  (GITHUB_REPOSITORY e GITHUB_TOKEN no ambiente)
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

async function request(fetchFn, url, token) {
  const headers = { 'User-Agent': 'nexora-publish-guard' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (url.startsWith('https://api.github.com/')) headers.Accept = 'application/vnd.github+json';
  const response = await fetchFn(url, { headers, signal: AbortSignal.timeout(20_000) });
  const body = response.status === 200 ? await response.json() : null;
  return { status: response.status, body };
}

// Sem credencial nenhuma: se um estranho consegue listar as tags, o pacote é público.
async function assertNotPublic(fetchFn, image) {
  const denied = [401, 403, 404];
  const auth = await request(fetchFn, `https://ghcr.io/token?service=ghcr.io&scope=repository:${image}:pull`);
  if (denied.includes(auth.status)) return;
  if (auth.status !== 200 || !auth.body?.token) {
    throw new Error(`Não foi possível testar o acesso anônimo ao GHCR (HTTP ${auth.status}).`);
  }
  const tags = await request(fetchFn, `https://ghcr.io/v2/${image}/tags/list`, auth.body.token);
  if (tags.status === 200) throw new Error('O pacote GHCR aceita leitura anônima (é PÚBLICO).');
  if (!denied.includes(tags.status)) {
    throw new Error(`Resposta inesperada no teste anônimo do GHCR (HTTP ${tags.status}).`);
  }
}

/**
 * phase "pre": pacote privado ou inexistente. "new": obrigatoriamente inexistente.
 * "post": pacote existente e privado. packageName: padrão é o nome do repositório.
 */
export async function verify({ phase, repository, token, packageName, fetchFn = fetch }) {
  if (!['pre', 'new', 'post'].includes(phase)) throw new Error('Fase deve ser "pre", "new" ou "post".');
  if (!token || !/^[^/]+\/[^/]+$/.test(repository ?? '')) {
    throw new Error('Defina GITHUB_REPOSITORY e GITHUB_TOKEN.');
  }
  const [owner, repoName] = repository.toLowerCase().split('/');
  const name = packageName || repoName;

  const repo = await request(fetchFn, `https://api.github.com/repos/${repository}`, token);
  if (repo.status !== 200 || repo.body?.visibility !== 'private') {
    throw new Error(
      `Repositório não confirmado como privado (HTTP ${repo.status}, visibilidade ${repo.body?.visibility ?? 'desconhecida'}).`,
    );
  }

  const url = `https://api.github.com/users/${owner}/packages/container/${encodeURIComponent(name)}`;
  const pkg = await request(fetchFn, url, token);
  let visibility;
  if (pkg.status === 200 && phase === 'new') {
    throw new Error(`O pacote ${name} já existe: publicação cancelada.`);
  } else if (pkg.status === 200) {
    visibility = pkg.body?.visibility;
    if (visibility !== 'private') {
      throw new Error(`Pacote GHCR não é privado (visibilidade ${visibility ?? 'desconhecida'}).`);
    }
  } else if (pkg.status === 404 && phase !== 'post') {
    // 404 também cobre um pacote privado sem acesso; nesse caso o próprio push é recusado.
    visibility = 'inexistente';
  } else {
    throw new Error(`Não foi possível confirmar a visibilidade do pacote (HTTP ${pkg.status}).`);
  }

  await assertNotPublic(fetchFn, `${owner}/${name}`);
  return { image: `ghcr.io/${owner}/${name}`, repository: 'private', package: visibility };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const phase = process.argv[2];
  const report = (line) => {
    console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
  };
  try {
    const result = await verify({
      phase,
      repository: process.env.GITHUB_REPOSITORY,
      token: process.env.GITHUB_TOKEN,
      packageName: process.env.GHCR_PACKAGE,
    });
    report(
      `[${phase}] ${new Date().toISOString()} ${result.image}: repositório=${result.repository}, pacote=${result.package}, leitura anônima=negada`,
    );
  } catch (error) {
    report(`[${phase}] FALHA: ${error.message}`);
    if (phase === 'post') {
      report('A imagem já foi enviada: confira agora o pacote nas configurações do GitHub.');
    }
    process.exitCode = 1;
  }
}
