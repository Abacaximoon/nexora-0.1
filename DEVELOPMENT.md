# Desenvolvimento

Guia do ambiente local. Estado do projeto: pré-v1.0 — fatia vertical v0.2 ("Biblioteca funcional") + adiantamentos da v0.3 ("Upload avançado") + as duas interfaces e o assistente novo da 0.2, com envio por destino, duplicados e movimentação lógica (ver README.md). A **`0.2.0-beta.3`** foi enviada à `main` do repositório privado (commit `395915afedacfa6fdc2c2a1338df3ad3a53f5647`), rotulada com a tag `v0.2.0-beta.3` e publicada como pré-release privada com código-fonte e imagem Docker privada ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets binários, editada para referir a imagem e o run). A CI passou em todos os trabalhos — lint, tipos, testes/integração, E2E, build da imagem Docker (sem publicar) e auditoria ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)). Com autorização explícita do dono, a imagem foi publicada **somente** como pacote **privado** `ghcr.io/abacaximoon/nexora-private` (tags `v0.2.0-beta.3` e `latest`) pelo workflow manual `publish-ghcr-current.yml` (build, inspeção, subida de stack de teste, publicação) — [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144), sucesso; o pacote público `ghcr.io/abacaximoon/nexora` e o histórico `ghcr.io/abacaximoon/nexora-0.1` seguem inalterados. Validação local (registro em `TASKS.md`): lint/typecheck/build sem erros, **362 unitários** (shared 22, media 59, API 133, worker 11, web 100, scripts 37), integração real com **186 verificações, 0 falhas**, E2E Chromium **21/21 em perfis novos**. Não houve Docker/Dockge real neste host (a stack de teste do run de publicação rodou no runner Linux); subir a stack no ambiente do usuário e o upgrade real com dados da 0.1 seguem sem teste. Histórico: a tag `v0.2.0-beta.2` segue mantida, sem pré-release, e sua CI ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)) passou em testes/integração e auditoria, mas falhou no build da imagem (compilação web) e no cenário 18 (menu com botão direito) no Linux. Resultados **da árvore `0.2.0-beta.1`**, gravados em 28/12/2026 (reexecução): lint **0 erros / 0 avisos**, typecheck limpo, **~218 unitários + 1 skip**, integração **154 verificações, 0 falhas**, **E2E 11/11 em duas execuções** — registro histórico datado dessa árvore. Registro histórico da linha 0.1: workflows `.github/workflows/` rodaram com sucesso no GitHub em 28/12/2026 (run 52238077854, push `5dac6e1` + tag `v0.1.0`); naquela CI o build da imagem foi validado no job `docker`.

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

Resultados registrados em 28/12/2026 (árvore `0.2.0-beta.1`): `npm run lint` com saída 0, **sem avisos** (os 2 `react-hooks/exhaustive-deps` da linha 0.1 foram resolvidos); `npm run typecheck` e `npm run build` com saída 0 — o Vite avisa de chunk > 500 kB: `index` ~817,87 kB (263,67 kB gzip), `hls.js` ~597,45 kB carregado **somente sob demanda** (HLS futuro) e CSS ~75,78 kB; unitários somando **~218 passando + 1 skip**, por workspace: shared 17, media 50 (+1 skip sem `FFMPEG_PATH`/`FFPROBE_PATH`), api 78, worker 1, web 62 e scripts 10 (`node --test`: versão, verificação de imagem e de privacidade do GHCR). O teste de versão falha se `package.json`/workspaces/lockfile/`compose.yaml` divergirem.

### Integração real

`npm run test:integration` roda `scripts/integration.mjs`: sobe API+worker compilados em portas aleatórias contra **PostgreSQL, Redis e FFmpeg reais** e gera vídeos de verdade com FFmpeg. Variáveis:

```sh
NEXORA_TEST_DATABASE_URL=postgresql://.../nexora_test   # obrigatório; o nome do banco DEVE terminar em _test ou _b2
NEXORA_TEST_REDIS_URL=redis://host:6379/5               # obrigatório; usa uma DB numérica separada
FFMPEG_PATH=/caminho/ffmpeg  FFPROBE_PATH=/caminho/ffprobe
NEXORA_TEST_DIR=/caminho/scratch                        # opcional (padrão: tmp do sistema)
```

**Aviso: o script dá `DROP SCHEMA public` no banco informado e `FLUSHDB` na DB do Redis indicada.** Ele também exercita o upgrade desde a migração inicial com dados preexistentes e confere `prisma migrate diff` (migrações × schema) sem diferença. Última execução registrada (28/12/2026, árvore 0.2.0-beta.1, PostgreSQL 17.6 + Redis 8.12.2 + FFmpeg 9.1): **154 verificações OK, 0 falhas** (registro anterior na linha 0.1: 137); execuções das árvores beta.2 e beta.3 constam de `TASKS.md` (beta.3: **186 verificações, 0 falhas**, em ambiente dedicado).

### E2E (Playwright)

O repositório contém `playwright.config.ts`, `tests/e2e/nexora.spec.ts` (**19 cenários em série**: setup pelo assistente, upload de filme com edição/favoritos/minha lista, player/progresso/retomada/histórico, série com dois episódios, Caixa de Entrada revisar/salvar e ignorar/restaurar, explorar/visão geral/jobs, escanear pasta, as duas interfaces + destaque e animações por conta, usuário comum/permissões, telas móveis sem rolagem horizontal, cartões/ordem/biblioteca de sistema protegida/preferências de envio, **arraste nativo no cartão e fora dele sem modal**, **pastas virando série/temporada por arraste e pelo botão "Enviar pasta"**, múltiplos envios com navegação/minimização/exclusão durante a transferência, rejeição de arquivos incompatíveis, **duplicados revisar ou descartar conforme a preferência**, **mover obras (menu e arraste) e editar em lote** e **excluir biblioteca com obras transferindo para Não classificados**) e `tests/e2e/quick-setup.spec.ts` (**2 cenários opt-in**, pulados sem `E2E_QUICK_BASE_URL`: configuração rápida que deixa **só a biblioteca de sistema** com envio automático sem modal, e pausar/continuar/cancelar/queda de conexão/retomar após recarregar). Os dois spec opt-in exigem um **segundo servidor limpo e isolado** (banco, Redis, mídia e uploads próprios) e **não são usados no ambiente de avaliação** entregue. O que o código exige:

- `@playwright/test` 1.66.1 (devDependency do `package.json` raiz; binários do navegador instalados separadamente com `npx playwright install chromium`);
- **aplicação já em execução** (config não usa `webServer`): API + worker + frontend servidos (build `dist` do web ou Vite com proxy) — `E2E_BASE_URL` (padrão `http://127.0.0.1:8585`);
- **servidor limpo**: o teste 1 exige `needsSetup: true`; as contas do assistente e dos fluxos são **geradas aleatoriamente a cada execução** (e-mail e senha fortuitos em `tests/e2e/helpers.ts`) — não há credenciais fixas no spec;
- pastas de mídia com vídeos reais: `E2E_MEDIA_DIR` (padrão `<tmp>/opencode/nexora-test-media`) com `Filme.Teste.2025.1080p.mp4`, `Serie.Teste.S01E01.1080p.mkv`, `Serie.Teste.S01E02.1080p.mkv`; a raiz de mídia do servidor precisa corresponder a uma pasta de teste (`.../nexora-e2e*/media`, conferida no setup), pois o E2E grava arquivos nela; evidências em `test-results/e2e`, artefatos do Playwright em `test-results/artifacts` (apagada a cada execução);
- para os cenários opt-in, `E2E_QUICK_BASE_URL` deve apontar para **outro** servidor (origem diferente da principal), recém-criado e limpo — o spec recusa a mesma origem e exige `needsSetup: true`.

Execução: `npm run test:e2e` (script raiz; equivale a `playwright test`). **Resultados registrados em 28/12/2026 na árvore 0.2.0-beta.1: 11/11 aprovados em duas execuções completas** (Windows, Node 24.23.0; a segunda contra um servidor **recriado do zero**), contra API+worker+PostgreSQL+Redis+FFmpeg em execução e estado limpo; no console das páginas só o 401 esperado de `/api/auth/me` antes do login (conferido nas execuções) — registro histórico dessa árvore; as execuções da beta.2, da beta.3 (E2E Chromium 21/21 em perfis novos e distintos) e a ativação dos opt-in ficam registradas em `TASKS.md`. Evidências em `test-results/e2e/` — pasta ignorada pelo git. Atenções: rodar de novo exige **servidor limpo novamente**; os cenários opt-in correm **só** contra o servidor isolado apontado por `E2E_QUICK_BASE_URL`, jamais contra o ambiente de avaliação entregue; o job `e2e` do workflow `ci.yml` documenta o preparo completo (gera os vídeos com FFmpeg, migra, sobe API+worker) — passou na execução da CI **da linha 0.1** em 28/12/2026 (run 52238077854, registro histórico; na CI da tag `v0.2.0-beta.2`, testes/integração e auditoria passaram, mas o build da imagem falhou na compilação web e o cenário 18 falhou no Linux — [run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190); na CI da beta.3 o trabalho E2E passou, entre todos os demais — [run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)). Cobertura que os specs ainda não exercitam: **fluxo do Content Manager**, papel Kids, outros navegadores, aparelho real, leitor de tela e auditoria completa de acessibilidade/teclado (no mobile só navegação/overflow; o papel Guest entrou no cenário 10). Os fluxos que a beta.1 registrava como descobertos — pausar/retomar e queda de rede na UI, seleção de pasta pelo diálogo nativo, modo rápido conduzido até o fim, duplicados, movimentação em massa e exclusão com transferência — **ganharam cenários** na suíte ampliada (principal e opt-in); os resultados dessas execuções constam de `TASKS.md`.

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
| `NEXORA_HOST` | automático | endereço de escuta da API: `127.0.0.1` fora de contêiner, `0.0.0.0` dentro (detectado); defina manualmente só com intenção explícita de expor |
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
| Docker: `NEXORA_DATA_PATH`, `PUID`, `PGID`, `TZ`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD` | ver `.env.example`/`compose.yaml` | só as senhas são obrigatórias |

## Depuração

- API: logs Nest (Logger) no stdout; erros 5xx são logados com stack pelo `ApiExceptionFilter`. Swagger em `/api/docs` para experimentar rotas com o cookie de sessão.
- Worker: logs JSON (`{time,level,msg,...}`) no stdout; `stop_grace_period` de 60 s no Compose permite terminar jobs em andamento.
- Fila: `redis-cli` na DB do Nexora (keys da fila `nexora`); o estado autoritativo é a tabela `ProcessingJob` (a UI de Administração → Processamento lê o banco).
- Uploads: inspecione `<uploads>/.partial|.incoming|.trash` (nomes são UUIDs de sessão); `HEAD /api/uploads/:id` mostra o offset que o servidor vê.
- `GET /api/health` diferencia banco (`error`/503) de Redis (`degraded`).
- Frontend: `npm run dev -w @nexora/web` com React DevTools + TanStack Query Devtools; os testes web rodam em jsdom.

## Docker (não executado neste ambiente)

```sh
node scripts/generate-env.mjs
docker compose up -d --build
```

Detalhes em docs/DOCKER.md — incluindo o caminho de atualização pela imagem pronta do pacote privado `ghcr.io/abacaximoon/nexora-private` (token `read:packages` no host; o Compose oficial da tag segue sendo o build local).

Para experimentos sem tocar no desenvolvimento nem em instalações existentes, a beta.2 traz dois apoios no repositório: o perfil Compose limpo (`scripts/compose-fresh.mjs`) cria projeto, volumes, pasta de dados e segredos exclusivos por versão/execução, em porta diferente de 8585, escutando só em loopback, sem ler o `.env` do repositório e sem remover nada; o lançador local (`scripts/local-beta.mjs`) sobe instâncias por perfil nomeado, recusando as portas reservadas (8585, PostgreSQL e Redis do desenvolvimento) e exigindo host em `127.x.x.x` — como o cookie de sessão é separado por **host** (não por porta), cada perfil usa um endereço de loopback próprio. Nenhum dos dois apaga mídia, banco ou volume alheio, e nenhum serve como ambiente de avaliação final (regra em `AGENTS.md`; resultados em `TASKS.md`).

## Versão

A versão fica só no `package.json` raiz. Para mudá-la, edite-a e rode `npm run version:sync`
(replica nos workspaces, no lockfile e no `compose.yaml`); `npm test` falha se houver divergência.
A API e o worker leem a versão em tempo de execução (`@nexora/config`).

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
| `EPERM` no `prisma generate` (Windows) ao editar o backend | a API/worker em execução mantém o client travado — pare os processos antes de regenerar |
| `pg_trgm` falha ao migrar | usuário do banco sem privilégio para criar extensão (ou PostgreSQL < 12) |
| E2E falha no teste 1 | servidor não está limpo (`needsSetup` false) — aponte para instância zerada |
| Mídia some após trocar disco | local ficou `UNAVAILABLE` por design; confira status em Administração → Armazenamento e refaça o check |
