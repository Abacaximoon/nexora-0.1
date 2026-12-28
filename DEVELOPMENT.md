# Desenvolvimento

Guia do ambiente local. Estado do projeto: pré-v1.0, fatia vertical v0.2 ("Biblioteca funcional") + adiantamentos da v0.3 ("Upload avançado") — ver README.md. **A stack em si não foi executada em Docker neste ambiente de desenvolvimento** — tudo que depende de runtime Docker está marcado. Há lint (`npm run lint`), testes gravados em 28/12/2026 (typecheck/build limpos, 166 unitários, integração 137/137, **E2E 10/10**) e workflows `.github/workflows/` que **rodaram com sucesso no GitHub em 28/12/2026** (run 52238077854, push `main` `5dac6e1` + tag `v0.1.0`; o build da imagem foi validado no job `docker`).

## Pré-requisitos

| Ferramenta | Versão | Observação |
|---|---|---|
| Node.js | >= 24 (`engines` do root `package.json`) | npm vem junto; monorepo npm workspaces |
| PostgreSQL | >= 12 (17 recomendado — é o que o Compose usa) | precisa de `pg_trgm` (a migração cria a extensão) e permissão para `CREATE EXTENSION` |
| Redis | 7.x ou superior (Compose usa 7; desenvolvimento validado com 8.12.2) | filas BullMQ; use `maxmemory-policy noeviction` |
| FFmpeg/FFprobe | qualquer recente (validado com 9.1 na integração) | no PATH, ou `FFMPEG_PATH`/`FFPROBE_PATH` |
| Git | — | `.gitattributes` força LF em `*.sh`, Dockerfile e `*.sql` |

## Instalação

```sh
npm install
node scripts/generate-env.mjs        # cria .env com segredos aleatórios (mode 0600)
```

Edite o `.env` local: `DATABASE_URL`/`REDIS_URL` apontam para localhost (fora do Docker, o Compose monta as próprias URLs), `NEXORA_MEDIA_ROOTS` para uma pasta absoluta de teste e `NEXORA_UPLOADS_DIR` (padrão `./data/uploads`). **Nunca versione `.env`** (está no `.gitignore`; o `.env.example` não leva segredos).

Primeira inicialização fora do Docker:

```sh
npm run prisma:migrate               # aplica migrações (deploy) no seu banco
npm run dev:api                      # API em http://localhost:8585/api (+docs)
npm run dev:worker                   # em outro terminal
npm run dev -w @nexora/web           # Vite em http://localhost:5173, proxy /api -> 8585
```

O proxy do Vite não exige CORS extra (comentário no `vite.config.ts` e `.env.example`): o backend valida `Origin` contra `Host`, por isso o proxy **não** usa `changeOrigin`.

## Build, typecheck e testes

```sh
npm run build           # prisma generate + pacotes + api/worker; web via run-optional (tolerante a ausência)
npm run typecheck       # tsc --noEmit em todos os workspaces
npm run lint            # eslint . (eslint.config.mjs: bugs reais; react-hooks no web; ignores de dist/data/media)
npm test                # vitest: shared, media, api, worker e web
npm run prisma:validate # schema coerente
```

Unitários não precisam de banco/Redis/FFmpeg (mocks), exceto casos auto-saltados:

- `packages/media/test/probe-safety.test.ts` pula o teste real de ffprobe sem `FFMPEG_PATH`/`FFPROBE_PATH` (`it.skipIf`).

Resultados registrados em 28/12/2026: `npm run lint` com saída 0 (2 avisos `react-hooks/exhaustive-deps`: `Player.tsx`, `ExplorePage.tsx`); `npm run typecheck` e `npm run build` com saída 0 (o Vite avisa de chunks > 500 kB: principal ~798 kB; `hls.js` ~597 kB sob demanda); unitários somando **166** (shared 17, media 51 com env — sem env, 50+1 skip —, api 62, worker 1, web 35).

### Integração real

`npm run test:integration` roda `scripts/integration.mjs`: sobe API+worker compilados em portas aleatórias contra **PostgreSQL, Redis e FFmpeg reais** e gera vídeos de verdade com FFmpeg. Variáveis:

```sh
NEXORA_TEST_DATABASE_URL=postgresql://.../nexora_test   # obrigatório; o nome do banco DEVE terminar em _test ou _b2
NEXORA_TEST_REDIS_URL=redis://host:6379/5               # obrigatório; usa uma DB numérica separada
FFMPEG_PATH=/caminho/ffmpeg  FFPROBE_PATH=/caminho/ffprobe
NEXORA_TEST_DIR=/caminho/scratch                        # opcional (padrão: tmp do sistema)
```

**Aviso: o script dá `DROP SCHEMA public` no banco informado e `FLUSHDB` na DB do Redis indicada.** Ele também exercita o upgrade a partir da migração inicial com dados preexistentes. Última execução registrada (28/12/2026, PostgreSQL 17.6 + Redis 8.12.2 + FFmpeg 9.1): **137 verificações OK, 0 falhas**.

### E2E (Playwright)

O repositório contém `playwright.config.ts` e `tests/e2e/nexora.spec.ts` (10 cenários: setup assistido, upload pela UI, player/progresso/histórico, série, Inbox com commit/ignorar/restaurar, explorar/admin/jobs, scan, usuários/permissões e telas 390×844 sem scroll horizontal). O que o código exige:

- `@playwright/test` 1.66.1 (devDependency do `package.json` raiz; binários do navegador instalados separadamente com `npx playwright install chromium`);
- **aplicação já em execução** (config não usa `webServer`): API + worker + frontend servidos (build `dist` do web ou Vite com proxy) — `E2E_BASE_URL` (padrão `http://127.0.0.1:8585`);
- **servidor limpo**: o teste 1 exige `needsSetup: true`; credenciais de teste do assistente são fixas no spec;
- pastas de mídia com vídeos reais: `E2E_MEDIA_DIR` (padrão `<tmp>/opencode/nexora-test-media`) com `Filme.Teste.2025.1080p.mp4`, `Serie.Teste.S01E01.1080p.mkv`, `Serie.Teste.S01E02.1080p.mkv`; evidências em `test-results/e2e`, artefatos do Playwright em `test-results/artifacts` (apagada a cada execução).

Execução: `npm run test:e2e` (script raiz; equivale a `playwright test`). **Resultado registrado em 28/12/2026: 10/10 testes aprovados em uma única execução (34,4 s)** contra API+worker+PostgreSQL+Redis+FFmpeg em execução e servidor limpo; sem erros de JavaScript nas páginas (apenas o 401 esperado de `/api/auth/me` antes do login). Evidências gravadas em `test-results/e2e/` (17 PNGs desktop, 6 mobile, `console.log`) — a pasta é ignorada pelo git. Atenções: rodar de novo exige **servidor limpo novamente**; o job `e2e` do workflow `ci.yml` documenta o preparo completo (gera os vídeos com FFmpeg, migra, sobe API+worker) e **passou na execução da CI em 28/12/2026** (run 52238077854). Cobertura ainda não coberta pelo E2E: reprodução de MKV no navegador, seleção de pasta inteira pelo diálogo do SO, pausar/retomar upload na UI, papéis Guest/Kids/Content Manager, outros navegadores e auditoria completa de acessibilidade/teclado (no mobile só navegação/overflow).

## Estrutura do projeto

Ver ARCHITECTURE.md. Resumo prático por workspace: `apps/api/src/<domínio>` (controller+service+dto juntos), `apps/web/src/features/<domínio>`, regras transversais de mídia em `packages/media`, regras de catálogo/importação em `packages/catalog` (compartilhadas entre API e worker — **não duplique** lógica entre os dois apps).

## Como adicionar uma migração

1. Edite `packages/database/prisma/schema.prisma`.
2. `npm run prisma:migrate:dev -- --name <descricao_snake>` gera a pasta versionada.
3. Revise o SQL: mudanças devem ser **aditivas** (colunas nullable/com default, índices, CHECKs como `num_nonnulls(...)` nos exemplos existentes); nada de DROP destrutivo sem plano explícito e aprovação.
4. `npm run prisma:validate`, `npm run build` (regenera client), rode os testes; idealmente, o script de integração valida o upgrade sobre dados.
5. Aplique em outros ambientes com `npm run prisma:migrate` (o entrypoint Docker também aplica na subida da API — só a API migra).

## Variáveis de ambiente

Toda a lista comentada está em `.env.example`; a leitura/validação (com erros agregados e faixas) fica em `packages/config/src/index.ts`. As mais importantes:

| Variável | Padrão | Notas |
|---|---|---|
| `DATABASE_URL` / `REDIS_URL` | — / `redis://localhost:6379` | obrigatória a primeira (`postgresql://...`) |
| `NEXORA_PORT` | 8585 | |
| `NEXORA_MEDIA_ROOTS` | `/media` | raízes permitidas (vírgula); em dev use caminho absoluto local |
| `NEXORA_UPLOADS_DIR` | `./data/uploads` | relativo à raiz do projeto em dev; `/uploads` no Docker |
| `NEXORA_MAX_UPLOAD_BYTES` | 200 GiB | |
| `NEXORA_UPLOAD_RESERVE_BYTES` | 512 MiB | espaço que uploads nunca consomem (507) |
| `NEXORA_UPLOAD_EXPIRY_DAYS` | 7 | 1–90 |
| `NEXORA_REQUEST_TIMEOUT_SECONDS` | 21600 (6 h) | 60–604800 |
| `NEXORA_JOB_RETENTION_DAYS` | 30 | |
| `WORKER_CONCURRENCY` | 2 | 1–8 |
| `ARGON2_CONCURRENCY` | 2 | 1–8 (64 MiB por hash) |
| `SESSION_TTL_DAYS` | 30 | |
| `COOKIE_SECURE` / `NEXORA_PUBLIC_URL` | false / vazio | Secure automático se a URL pública for https |
| `CORS_ORIGINS` | vazio | só para origens externas reais |
| `TRUST_PROXY` | 0 | nº de proxies confiáveis; ver SECURITY.md |
| `FFMPEG_PATH` / `FFPROBE_PATH` | PATH | |
| Docker: `NEXORA_IMAGE`, `NEXORA_MEDIA_PATH`, `PUID`, `PGID`, `TZ`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD` | ver `.env.example`/compose | segredos gerados por `scripts/generate-env.mjs` |

## Depuração

- API: logs Nest (Logger) no stdout; erros 5xx são logados com stack pelo `ApiExceptionFilter`. Swagger em `/api/docs` para experimentar rotas com o cookie de sessão.
- Worker: logs JSON (`{time,level,msg,...}`) no stdout; `stop_grace_period` de 60 s no Compose permite terminar jobs em andamento.
- Fila: `redis-cli` na DB do Nexora (keys da fila `nexora`); o estado autoritativo é a tabela `ProcessingJob` (a UI de Administração → Processamento lê o banco).
- Uploads: inspecione `<uploads>/.partial|.incoming|.trash` (nomes são UUIDs de sessão); `HEAD /api/uploads/:id` mostra o offset que o servidor vê.
- `GET /api/health` diferencia banco (`error`/503) de Redis (`degraded`).
- Frontend: `npm run dev -w @nexora/web` com React DevTools + TanStack Query Devtools; os testes web rodam em jsdom.

## Docker (não executado neste ambiente)

`docker-compose.dev.yml` é apenas um override de build (mesmo `Dockerfile` para api e worker). Uso previsto:

```sh
node scripts/generate-env.mjs
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

**Nunca executados** (nem localmente — sem Docker no host Windows — nem no GitHub): o job `docker` do `ci.yml` faz compose config + build + inspeção de conteúdo da imagem, mas os workflows ainda não rodaram. Antes de confiar, valide: build da imagem, entrypoint (migrate → api; worker sem migrate), healthchecks, PUID/PGID, posse de `/uploads`, SIGTERM e comportamento com `:ro` em `/media`.

## Solução de problemas comuns

| Sintoma | Causa provável / ação |
|---|---|
| `Configuração inválida: DATABASE_URL...` ao subir | `.env` ausente/errado — gere com o script e ajuste as URLs |
| API sobe, mas `/api/health` fica `degraded` | Redis fora/URL errada; uploads ficam "processando" até o worker voltar |
| Upload cai com 507 | disco abaixo da reserva — aumente espaço ou ajuste `NEXORA_UPLOAD_RESERVE_BYTES` |
| Uploads param em "Processando" | worker parado ou fila sem Redis; veja "Tentar novamente" (reprocessar) e os logs do worker |
| Vídeo não toca no navegador | Direct Play: codec/contêiner não suportado (HEVC/MKV); transcodificação ainda não existe |
| Todos os logins compartilham bloqueio atrás de proxy | `TRUST_PROXY=0` — ajuste para o número real de proxies |
| Login com muitos 429 em teste automatizado | os RateLimiters são por IP/15 min; use um IP ou aguarde; testes de login reaproveitam sessão |
| `pg_trgm` falha ao migrar | usuário do banco sem privilégio para criar extensão (ou PostgreSQL < 12) |
| E2E falha no teste 1 | servidor não está limpo (`needsSetup` false) — aponte para instância zerada |
| Mídia some após trocar disco | local ficou `UNAVAILABLE` por design; confira status em Administração → Armazenamento e refaça o check |
