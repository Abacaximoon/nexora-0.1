# Desenvolvimento

Guia do ambiente local. Estado do projeto: pré-v1.0 — fatia vertical v0.2 ("Biblioteca funcional") + adiantamentos da v0.3 ("Upload avançado") + a opção de interface e o assistente novo da 0.2, com envio por destino, duplicados, movimentação lógica e, desde a **0.2.5**, **artes reais geradas dos próprios vídeos**, o **"Pular configuração (modo de teste)"** no assistente (gate `NEXORA_SETUP_SKIP`, desligado por padrão em produção) e a **interface unificada na rodada final**: as opções **Beta e Minimalista são idênticas** — ambas renderizam o **desenho da Beta 3** (menu lateral fixável, "Buscar no acervo", "Olá", destaques rotativos, primeiro acesso), com mesma descrição/prévia no seletor e `data-ui` sempre `minimal`; a preferência `uiVariant` (conta) e o padrão do servidor continuam persistidos. O **catálogo editorial da Beta e a fonte Bricolage Grotesque foram removidos**; estágios anteriores do ciclo — "sala de projeção" (`Newsreader`), unificação clássica e "sala de cinema editorial" (`Italiana`/`Cormorant`) — ficaram só como histórico; ver README.md. A versão atual é a **`0.2.7`** (`versionName` "Nexora 0.2.7"; **TVmaze para séries sem chave** com consentimento próprio e separado do TMDB, **episódios soltos** com seleção manual, painel unificado **Administração → Metadados**, jobs `METADATA` com `provider`; **sem migração nova**; código da rodada `1017ea4`), com release de referência [v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7) e imagem `ghcr.io/abacaximoon/nexora:v0.2.7`/`:latest` (linux/amd64). Validação inicial registrada em `TASKS.md` (suítes; integração com PostgreSQL/Redis/FFmpeg reais e **provedores externos simulados**; E2E local com API real — incluindo cenários do TVmaze); **TMDB contra serviço/credencial real não validado**; nenhum dado de instalação ou credencial de usuário foi usado nas execuções. A linha anterior, **`0.2.6` (histórico)** (TMDB com credencial pessoal + consentimento, jobs `METADATA`, cache `tmdb`/`tmdb-preview`, migração aditiva `20270102000000_person_external_id`), foi **publicada em 29/12/2026**: release [v0.2.6](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.6) (tag = `e322131`) e imagens `ghcr.io/abacaximoon/nexora:v0.2.6`/`:latest` no GHCR público (mesmo digest anônimo `sha256:6e7abb…32d4b`, linux/amd64; publicação run [52453243396](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52453243396): inspeção/smoke/stack isolada no runner). Validação registrada: **CI verde** (run [52452394806](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52452394806): **integração 296/0 com TMDB simulado**, **19 E2E**, auditoria de produção sem críticas); **local final 579 testes + 1 ignorado** (symlink Windows; 22+66+220+65+157+49), build **869,73 kB**, **E2E 19+2+1 (TMDB)** com PostgreSQL/Redis/FFmpeg reais e **TMDB simulado (loopback)** — **sem teste com credencial real nem no servidor do usuário**; avaliação limpa FINAL `avaliacao-v026-02` (`http://127.0.0.13:8597/setup`) em `TASKS.md`. Ela sucede a **`0.2.5`**, **publicada em 29/12/2026** como release pública (código: [v0.2.5](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5), tag = `ba0e9ac`; **CI verde no envio** — run [52439880882](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52439880882), commit `536486f`; **imagem no GHCR público** — `ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest`, run [52443560893](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52443560893), mesma imagem no runner, leitura anônima confirmada), sem deploy; validação local (28/12/2026): lint 0 erros/0 avisos, typecheck/build com saída 0, diff e `version.mjs --check` OK, **473 unitários**, **E2E 19+2 na rodada atual** (cenário 9 confere o mesmo desenho e a persistência das preferências; larguras 360/768/1200/1440; 32/36 capturas idênticas entre as opções, 4 só com a marcação diferente; catálogos vazios simulados) e skip conferido em teste; a **integração (registro anterior: 221/0) não foi reexecutada nesta rodada**; ambiente de avaliação **`avaliacao-v025-07`** (`http://127.0.0.11:8595/setup`) registrado em `TASKS.md`. Registro histórico: a **`0.2.0-beta.3`** foi enviada à `main` do repositório (privado à época) (commit `395915afedacfa6fdc2c2a1338df3ad3a53f5647`), rotulada com a tag `v0.2.0-beta.3` e publicada como pré-release privada com código-fonte e imagem Docker privada ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets binários, editada para referir a imagem e o run). A CI passou em todos os trabalhos — lint, tipos, testes/integração, E2E, build da imagem Docker (sem publicar) e auditoria ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)). Com autorização explícita do dono, a imagem da beta.3 foi publicada como pacote **privado** do GHCR do projeto (tags `v0.2.0-beta.3` e `latest`) pelo workflow manual `publish-ghcr-current.yml` (build, inspeção, subida de stack de teste, publicação) — [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144), sucesso; no mesmo dia, outra execução autorizada publicou cópia no pacote público (run 52367134349); o pacote histórico da 0.1 segue inalterado. Validação local da beta.3 (registro em `TASKS.md`): lint/typecheck/build sem erros, **362 unitários** (shared 22, media 59, API 133, worker 11, web 100, scripts 37), integração real com **186 verificações, 0 falhas**, E2E Chromium **21/21 em perfis novos**. Não houve Docker/Dockge real neste host em nenhuma dessas árvores (a stack de teste do run de publicação rodou no runner Linux); subir a stack no ambiente do usuário e o upgrade real com dados da 0.1 seguem sem teste. Histórico: a tag `v0.2.0-beta.2` segue mantida, sem pré-release, e sua CI ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)) passou em testes/integração e auditoria, mas falhou no build da imagem (compilação web) e no cenário 18 (menu com botão direito) no Linux. Resultados **da árvore `0.2.0-beta.1`**, gravados em 28/12/2026 (reexecução): lint **0 erros / 0 avisos**, typecheck limpo, **~218 unitários + 1 skip**, integração **154 verificações, 0 falhas**, **E2E 11/11 em duas execuções** — registro histórico datado dessa árvore. Registro histórico da linha 0.1: workflows `.github/workflows/` rodaram com sucesso no GitHub em 28/12/2026 (run 52238077854, push `5dac6e1` + tag `v0.1.0`); naquela CI o build da imagem foi validado no job `docker`.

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

**Modo de teste no assistente (0.2.5):** fora de produção (`NODE_ENV !== 'production'`, como `npm run dev:api`) o `NEXORA_SETUP_SKIP` vale **true** por padrão, então a boas-vindas mostra **"Pular configuração (modo de teste)"** — um clique cria o admin `admin@nexora.local` com senha aleatória exibida **uma única vez** e a biblioteca **Não classificados**, e você entra direto no app. Para forçar em qualquer contexto: `NEXORA_SETUP_SKIP=true npm run dev:api`. O lançador local já liga o modo: `node scripts/local-beta.mjs start --name <perfil>` sobe os perfis de teste com skip ativo. Em **produção/Docker o botão fica desligado** por padrão (o Compose repassa `${NEXORA_SETUP_SKIP:-false}`); nunca habilite num servidor exposto (qualquer visitante criaria um administrador).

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
- `packages/media/test/thumbnails.test.ts` (0.2.5) pula o teste de extração real de miniatura com FFmpeg sem as mesmas variáveis. **Com `FFMPEG_PATH`/`FFPROBE_PATH` definidos nada é pulado** — foi assim que a suíte rodou na validação da 0.2.5 (473 passando, 0 pulados).

Resultados registrados em 28/12/2026 (árvore **`0.2.5`**): `npm run lint` **0 erros / 0 avisos**; `npm run typecheck` e `npm run build` com saída 0; **diff e `node scripts/version.mjs --check` OK**. Estado da interface na rodada final (avaliação 07): **Beta = Minimalista** — mesma `MinimalHome`/shell/CSS do desenho da Beta 3, mesma descrição/prévia no seletor, `data-ui` sempre `minimal`; **`features/beta/*`, `styles/beta.css` e a fonte Bricolage Grotesque foram removidos** (Italiana/Cormorant já haviam sido desinstaladas com o descarte da "sala de cinema editorial"). O Vite mantém o aviso de chunk > 500 kB (build da avaliação serve `index-DcOnlUmb.js`, sem tamanho reafixado nesta rodada; sem chunk sob demanda da Beta; medidas datadas de árvores anteriores ficam em `TASKS.md`); unitários somando **473 passando**, com a web reduzida pela remoção da suíte do catálogo editorial e demais áreas conforme `TASKS.md` (`node --test` + vitest). Registro histórico da árvore `0.2.0-beta.1`, 28/12/2026 (reexecução): lint **0 erros / 0 avisos**, typecheck limpo, **~218 unitários + 1 skip**, integração **154 verificações, 0 falhas**, **E2E 11/11 em duas execuções** — o Vite naquela árvore reportava `index` ~817,87 kB (263,67 kB gzip), CSS ~75,78 kB. O teste de versão falha se `package.json`/workspaces/lockfile/`compose.yaml` divergirem.

### Integração real

`npm run test:integration` roda `scripts/integration.mjs`: sobe API+worker compilados em portas aleatórias contra **PostgreSQL, Redis e FFmpeg reais** e gera vídeos de verdade com FFmpeg. Variáveis:

```sh
NEXORA_TEST_DATABASE_URL=postgresql://.../nexora_test   # obrigatório; o nome do banco DEVE terminar em _test ou _b2
NEXORA_TEST_REDIS_URL=redis://host:6379/5               # obrigatório; usa uma DB numérica separada
FFMPEG_PATH=/caminho/ffmpeg  FFPROBE_PATH=/caminho/ffprobe
NEXORA_TEST_DIR=/caminho/scratch                        # opcional (padrão: tmp do sistema)
```

**Aviso: o script dá `DROP SCHEMA public` no banco informado e `FLUSHDB` na DB do Redis indicada.** Ele também exercita o upgrade desde a migração inicial com dados preexistentes e confere `prisma migrate diff` (migrações × schema) sem diferença. Última execução **registrada** (28/12/2026, árvore **`0.2.5`**, com PostgreSQL/Redis/FFmpeg reais em instâncias isoladas e `FFMPEG_PATH`/`FFPROBE_PATH` definidos): **221 verificações OK, 0 falhas** — inclui artes (`/api/artwork` servindo JPEG válido, 401/404 de ACL, HEAD, cabeçalhos de cache, miniaturas batendo com o quadro sorteado, miniaturas diferentes entre episódios, recriação após apagar o cache pelo Escanear, limpeza de órfãos), o upgrade sem divergência de schema e o **"Pular configuração"** (o script liga `NEXORA_SETUP_SKIP=true` e checa: 403 `SETUP_SKIP_DISABLED` desligado sem criar nada, 201 ligado + cookie, `Origin` de outro site recusado, dois cliques simultâneos 201/409, login com as credenciais devolvidas, biblioteca de sistema criada e banco de teste limpo ao final). **Esta suíte não foi reexecutada na rodada de documentação que restaurou as duas interfaces (Minimalista/Beta); o número acima é o registro datado da execução anterior.** Execuções anteriores constam de `TASKS.md` (histórico: beta.3 e beta.2 — 186 verificações; beta.1, 28/12/2026, PostgreSQL 17.6 + Redis 8.12.2 + FFmpeg 9.1 — 154; linha 0.1 — 137; primeira medição da 0.2.5, antes do skip, — 204).

### E2E (Playwright)

O repositório contém `playwright.config.ts`, `tests/e2e/nexora.spec.ts` (**19 cenários em série**: setup pelo assistente, upload de filme com edição/favoritos/minha lista, player/progresso/retomada/histórico, série com dois episódios, Caixa de Entrada revisar/salvar e ignorar/restaurar, explorar/visão geral/jobs, escanear pasta, a interface unificada (cenário 9 "Minimalista e Beta com o mesmo desenho, preferências por conta e do servidor": as duas opções renderizam menu fixável/"Olá"/"Destaques" e a preferência persiste) + destaque e animações por conta, usuário comum/permissões, telas móveis sem rolagem horizontal, cartões/ordem/biblioteca de sistema protegida/preferências de envio, **arraste nativo no cartão e fora dele sem modal**, **pastas virando série/temporada por arraste e pelo botão "Enviar pasta"**, múltiplos envios com navegação/minimização/exclusão durante a transferência, rejeição de arquivos incompatíveis, **duplicados revisar ou descartar conforme a preferência**, **mover obras (menu e arraste) e editar em lote** e **excluir biblioteca com obras transferindo para Não classificados**) e `tests/e2e/quick-setup.spec.ts` (**2 cenários opt-in**, pulados sem `E2E_QUICK_BASE_URL`: configuração rápida que deixa **só a biblioteca de sistema** com envio automático sem modal, e pausar/continuar/cancelar/queda de conexão/retomar após recarregar). Os dois spec opt-in exigem um **segundo servidor limpo e isolado** (banco, Redis, mídia e uploads próprios) e **não são usados no ambiente de avaliação** entregue. O que o código exige:

- `@playwright/test` 1.66.1 (devDependency do `package.json` raiz; binários do navegador instalados separadamente com `npx playwright install chromium`);
- **aplicação já em execução** (config não usa `webServer`): API + worker + frontend servidos (build `dist` do web ou Vite com proxy) — `E2E_BASE_URL` (padrão `http://127.0.0.1:8585`);
- **servidor limpo**: o teste 1 exige `needsSetup: true`; as contas do assistente e dos fluxos são **geradas aleatoriamente a cada execução** (e-mail e senha fortuitos em `tests/e2e/helpers.ts`) — não há credenciais fixas no spec;
- pastas de mídia com vídeos reais: `E2E_MEDIA_DIR` (padrão `<tmp>/opencode/nexora-test-media`) com `Filme.Teste.2025.1080p.mp4`, `Serie.Teste.S01E01.1080p.mkv`, `Serie.Teste.S01E02.1080p.mkv`; a raiz de mídia do servidor precisa corresponder a uma pasta de teste (`.../nexora-e2e*/media`, conferida no setup), pois o E2E grava arquivos nela; evidências em `test-results/e2e`, artefatos do Playwright em `test-results/artifacts` (apagada a cada execução);
- para os cenários opt-in, `E2E_QUICK_BASE_URL` deve apontar para **outro** servidor (origem diferente da principal), recém-criado e limpo — o spec recusa a mesma origem e exige `needsSetup: true`.

Execução: `npm run test:e2e` (script raiz; equivale a `playwright test`). **Resultados registrados em 28/12/2026 na árvore `0.2.5`: 19+2** (spec principal **19/19** e os **2 opt-in** de configuração rápida verificados nesta rodada) em **dois servidores limpos e isolados** (`127.0.0.1:8611` e `127.0.0.2:8612`; Node 24.23.0, FFmpeg 9.1) rodando **em produção, com o skip desligado** — o cenário 1 exige que o botão "Pular configuração" **não** apareça (a função é testada na integração e em navegador à parte, não no E2E); sem `pageerror`. O **cenário 9** ("Minimalista e Beta com o mesmo desenho, preferências por conta e do servidor") confere que **as duas opções renderizam o mesmo desenho** — menu lateral **fixável** ("Fixar menu aberto"/"Desafixar menu"), **"Buscar no acervo"**, **"Olá, {nome}"**, **"Destaques"** rotativa (pausável) e **primeiro acesso** — além da **persistência** da preferência por conta **e** do padrão do servidor; o layout foi verificado nas **larguras 360, 768, 1200 e 1440**, com comparação das duas opções em **36 capturas: 32 idênticas**, 4 diferindo só pela opção marcada (catálogos vazios simulados). Registro histórico da árvore `0.2.0-beta.1` (28/12/2026): 11/11 aprovados em duas execuções completas (Windows, Node 24.23.0; a segunda contra um servidor **recriado do zero**), contra API+worker+PostgreSQL+Redis+FFmpeg em execução e estado limpo; no console das páginas só o 401 esperado de `/api/auth/me` antes do login (conferido nas execuções) — registro histórico datado dessa árvore; as execuções da beta.2 e da beta.3 (E2E Chromium 21/21 em perfis novos e distintos) ficam registradas em `TASKS.md`. Evidências em `test-results/e2e/` — pasta ignorada pelo git. Atenções: rodar de novo exige **servidor limpo novamente**; os cenários opt-in correm **só** contra o servidor isolado apontado por `E2E_QUICK_BASE_URL`, jamais contra o ambiente de avaliação entregue; o job `e2e` do workflow `ci.yml` documenta o preparo completo (gera os vídeos com FFmpeg, migra, sobe API+worker) — passou na execução da CI **da linha 0.1** em 28/12/2026 (run 52238077854, registro histórico; na CI da tag `v0.2.0-beta.2`, testes/integração e auditoria passaram, mas o build da imagem falhou na compilação web e o cenário 18 falhou no Linux — [run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190); na CI da beta.3 o trabalho E2E passou, entre todos os demais — [run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)). Cobertura que os specs ainda não exercitam: **fluxo do Content Manager**, papel Kids, outros navegadores, aparelho real, leitor de tela e auditoria completa de acessibilidade/teclado (no mobile só navegação/overflow; o papel Guest entrou no cenário 10). Os fluxos que a beta.1 registrava como descobertos — pausar/retomar e queda de rede na UI, seleção de pasta pelo diálogo nativo, modo rápido conduzido até o fim, duplicados, movimentação em massa e exclusão com transferência — **ganharam cenários** na suíte ampliada (principal e opt-in); os resultados dessas execuções constam de `TASKS.md`.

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
| `NEXORA_CACHE_DIR` | `./data/cache` | dados derivados das artes geradas: miniaturas em `<cache>/thumbnails/<uuid>.jpg` (0.2.5); no Docker é `/cache` (volume sob `NEXORA_DATA_PATH`); pode ser esvaziado — o **Escanear** recria as imagens |
| `NEXORA_MAX_UPLOAD_BYTES` | 200 GiB | |
| `NEXORA_UPLOAD_RESERVE_BYTES` | 512 MiB | espaço que uploads nunca consomem (507) |
| `NEXORA_UPLOAD_EXPIRY_DAYS` | 7 | 1–90 |
| `NEXORA_REQUEST_TIMEOUT_SECONDS` | 21600 (6 h) | 60–604800 |
| `NEXORA_JOB_RETENTION_DAYS` | 30 | |
| `WORKER_CONCURRENCY` | 2 | 1–8 |
| `ARGON2_CONCURRENCY` | 2 | 1–8 (64 MiB por hash) |
| `SESSION_TTL_DAYS` | 30 | |
| `COOKIE_SECURE` / `NEXORA_PUBLIC_URL` | false / vazio | Secure automático se a URL pública for https |
| `NEXORA_SETUP_SKIP` | `true` fora de produção / `false` em produção | bool estrito (`true`/`false`; valor inválido falha a config). Liga o **"Pular configuração (modo de teste)"** do assistente (`POST /api/setup/skip`, admin `admin@nexora.local` com senha de uso único). O lançador local (`local-beta-lib.mjs`) e a integração ligam; o **Compose repassa `${NEXORA_SETUP_SKIP:-false}`** e o Dockerfile fixa `NODE_ENV=production` → desligado no Docker. **Nunca habilite em servidor exposto** (qualquer visitante criaria um administrador) |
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

Detalhes em docs/DOCKER.md — incluindo o caminho de atualização pela imagem pública `ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest` (0.2.5; sem login) e o histórico do pacote privado da Beta 3 (token `read:packages` no host; o Compose oficial da tag segue sendo o build local).

Para experimentos sem tocar no desenvolvimento nem em instalações existentes, a beta.2 traz dois apoios no repositório: o perfil Compose limpo (`scripts/compose-fresh.mjs`) cria projeto, volumes, pasta de dados e segredos exclusivos por versão/execução, em porta diferente de 8585, escutando só em loopback, sem ler o `.env` do repositório e sem remover nada; o lançador local (`scripts/local-beta.mjs`) sobe instâncias por perfil nomeado, recusando as portas reservadas (8585, PostgreSQL e Redis do desenvolvimento) e exigindo host em `127.x.x.x` — como o cookie de sessão é separado por **host** (não por porta), cada perfil usa um endereço de loopback próprio. Nenhum dos dois apaga mídia, banco ou volume alheio, e nenhum serve como ambiente de avaliação final (regra em `AGENTS.md`; resultados em `TASKS.md`).

**Ambiente de avaliação da 0.2.5 (criado depois das mudanças, regra de entrega limpa em `AGENTS.md`):** instalação local dedicada `nexora-avaliacao-v025-07` (na pasta de trabalho do mantenedor, fora do repositório; cópia de runtime + ferramentas portáteis em `.tmp\tools`; web compilado `index-DcOnlUmb.js`), perfil **`avaliacao-v025-07`**, servido em **http://127.0.0.11:8595/setup** (host `127.0.0.11`, API 8595, PostgreSQL 61705, Redis 61706). Verificado na entrega: API `0.2.5`, `versionName` `Nexora 0.2.5`, saúde `ok`, `needsSetup: true`, **`skipAvailable: true`** com padrão de interface **`MINIMAL`**; **Chromium confirmou a boas-vindas e o botão do modo de teste — NÃO clicados**; tabelas lidas somente **zeradas** (`User`, `Library`, `MediaItem`, `Session`, …); nenhum seed ou administrador foi criado. Interface da rodada: **Beta = Minimalista** (desenho da Beta 3 para as duas opções; catálogo editorial e Bricolage removidos). Para retomar, na pasta da instalação: `& .\.tmp\tools\node-v24.23.0-win-x64\node.exe .\scripts\local-beta.mjs start --name avaliacao-v025-07` (`status`/`restart`/`stop` variantes); dados em `.tmp\profiles\avaliacao-v025-07` — **não limpar `.tmp`**. Este era o **ambiente atual da 0.2.5**. O **ambiente atual (0.2.6)** é o **`avaliacao-v026-02`** — `http://127.0.0.13:8597/setup` (`/api/health` `ok`/`0.2.6`, `needsSetup: true`, `skipAvailable: true`, padrão `MINIMAL`, `User`/`Session`/`Library`/`MediaItem` zerados; **Chromium conferiu o botão do modo de teste sem clicar**; sem seed; estado completo em `TASKS.md`); a avaliação anterior **`avaliacao-v026-01`** (`http://127.0.0.12:8596/setup`) permanece preservada. O ambiente da 0.2.5 era o **`avaliacao-v025-07`**. A avaliação **`avaliacao-v025-06`** (`127.0.0.10:8594`, com o catálogo editorial na Beta) **permanece preservada** (não a declaramos parada); `avaliacao-v025-05` (`127.0.0.9:8593`, cinema editorial descartado), `v025-04` e `v025-03` idem; os ambientes `avaliacao-v025-01`/`avaliacao-v025-02` seguem parados com os dados preservados; a avaliação da Beta 3 (`../nexora-avaliacao-beta3-01`, `127.0.0.3:8587`) permanece intocada.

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
