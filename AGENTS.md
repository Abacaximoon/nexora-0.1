# AGENTS.md — instruções para agentes de código

Este arquivo orienta agentes de IA e robôs que trabalham neste repositório. A fonte da verdade é **o código**; a documentação descreve o estado atual e pode atrasar. Em caso de divergência, o código vence — e a divergência deve ser reportada, não "corrigida" silenciosamente na documentação.

## Regra permanente — avaliação local limpa de cada versão (desde 0.2.0-beta.2)

- Separe o ambiente de desenvolvimento, o de testes automatizados e o de avaliação. Cada versão deve ser entregue em **um ambiente de avaliação novo**, criado **depois** dos testes, com banco, fila Redis, sessões, caches, configuração, caminhos de mídia e uploads inéditos. Use nomes de projeto, volumes e diretórios exclusivos por versão e execução. Não reutilize `.env`, cookies, dados ou chaves de instalações anteriores; use uma origem local nova para isolar também o armazenamento do navegador.
- Não apague nem redefina o ambiente anterior para obter uma instalação limpa. Nunca apague mídias originais, bancos ou volumes existentes. Não faça limpeza global do Docker. Se um caminho ou nome já estiver em uso, escolha outro. Valide migrações em uma cópia de teste separada.
- No ambiente entregue, não rode seeds, integração ou E2E. Não crie administrador, sessão, biblioteca personalizada nem mídia e não conclua o assistente. Apenas **Não classificados** deve ser criada automaticamente no momento apropriado da configuração. Uma atualização de instalação existente é um fluxo separado: deve preservar todos os registros e arquivos.
- Antes da entrega, confirme por leitura a versão, saúde, `needsSetup: true`, catálogo e contas vazios, e a tela inicial de `/setup`. Registre os resultados, o endereço de loopback e as limitações em `TASKS.md`. Escute somente na máquina local. Não faça publicação, push, túnel nem deploy externo.

## Estado do projeto

O Nexora está **abaixo de v1.0** (fatia vertical da v0.2 + adiantamentos da v0.3; versão atual `0.2.5` no `package.json` raiz e no `compose.yaml`, `versionName` "Nexora 0.2.5"), **publicada em 29/12/2026 com autorização explícita do dono**: release pública de **código-fonte** ([v0.2.5](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5), sem assets), repositório público no GitHub e **CI verde no envio** (run [52439880882](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52439880882), commit `536486f`); **imagem publicada no GHCR público do projeto** (`ghcr.io/abacaximoon/nexora:v0.2.5` e `:latest`, mesmo digest, linux/amd64, versão 0.2.5 na imagem; workflow manual `publish-ghcr-current.yml` com autorização do dono — [run 52443560893](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52443560893), 29/12/2026, `main` em `6518528`; camadas, smoke e stack isolada API/worker/SPA validadas no runner; leitura anônima confirmada; tag fonte `v0.2.5` = `ba0e9ac`), sem deploy. A 0.2.5 entregou **miniaturas/capas geradas do próprio vídeo** (FFmpeg; job `THUMBNAIL` com prioridade baixa, cache em `NEXORA_CACHE_DIR/thumbnails`, rota autenticada `GET /api/artwork/:id`) e o **"Pular configuração (modo de teste)"** no assistente — **função apenas para desenvolvimento/testes**, gateada por `NEXORA_SETUP_SKIP` (padrão `true` fora de produção, `false` em produção/Docker; `POST /api/setup/skip` + `skipAvailable` no status; admin `admin@nexora.local` com senha de uso único); **sem migração nova** (reusa `Artwork` e `JobType.THUMBNAIL`). A interface está **unificada na rodada de avaliação 07**: as opções **Beta e Minimalista são idênticas** — ambas renderizam o **desenho da Beta 3** por `features/minimal/*` + `styles/minimal.css` (`MinimalHome` com "Olá, {nome}", "Destaques" rotativos pausáveis e primeiro acesso; `MinimalShell` com menu lateral **fixável** "Fixar menu aberto"/"Desafixar menu" e "Buscar no acervo"); o `HomeRoute` re-exporta o `MinimalHome` (sem `lazy()`), o seletor (`VariantPicker`) mostra **descrição e prévia iguais** mudando só nome/marcação, e `usePreferences` grava **sempre `data-ui='minimal'`** no `<html>`. As preferências `uiVariant`/`uiVariantOverride` (conta) e o padrão do servidor **continuam persistidos e funcionais** (E2E confere), apenas sem diferença visual hoje. **Removidos na rodada 07:** `features/beta/*` (catálogo editorial "Acervo de"/"Na capa"/"Na fila"), `styles/beta.css`, tokens `[data-ui='beta']` e a fonte **Bricolage Grotesque** (desinstalada; `docs/LICENSES.md` lista só Inter e Manrope). Estágios **descartados** do ciclo 0.2.5 — "sala de projeção" (`Newsreader`), unificação com a Minimalista clássica, Minimalista Beta 3 + Beta catálogo editorial (avaliações 04/06, esta confirmada por 41/41 arquivos idênticos à 04) e "sala de cinema editorial" (`Italiana`/`Cormorant Garamond`, rodada 05) — **não são o estado atual**. Validação (28/12/2026, detalhe em `TASKS.md`): lint 0 erros/0 avisos, typecheck/build saída 0, diff e `version.mjs --check` OK, **473 unitários passando**, **E2E 19+2 na rodada atual** (principal 19/19 + 2 opt-in; cenário 1 exige a ausência do botão de skip em produção; cenário 9 — "Minimalista e Beta com o mesmo desenho, preferências por conta e do servidor" — confere a identidade visual e a persistência das preferências) e **skip conferido em teste** à parte; **32/36 capturas idênticas** entre Beta e Minimalista em **360/768/1200/1440**, 4 diferindo só pela opção marcada (catálogos vazios simulados); a **integração (registro local anterior: 221/0, com 17 do skip; 221/0 reproduzidos na CI do envio) e o Docker real não foram reexecutados nesta rodada local**. Chunk: build atual da avaliação serve `index-DcOnlUmb.js` (aviso do Vite > 500 kB mantido; nenhum tamanho novo reafixado nesta rodada). Ambiente de avaliação limpo **atual**: instalação local dedicada `nexora-avaliacao-v025-07` (na pasta de trabalho do mantenedor, fora do repositório), perfil `avaliacao-v025-07`, **http://127.0.0.11:8595/setup** (API 8595, PostgreSQL 61705, Redis 61706; saúde `ok`, versão `0.2.5`, `needsSetup: true`, `skipAvailable: true`, padrão `MINIMAL`, `User`/`Library`/`MediaItem`/`Session` zerados; **Chromium confirmou boas-vindas e botão, não clicados**; sem seed/administrador — não concluir o assistente; retomar com `scripts/local-beta.mjs ... --name avaliacao-v025-07`). A avaliação **`avaliacao-v025-06` permanece preservada** (não a declaramos parada); `v025-05`/`v025-04`/`v025-03` idem; `v025-01`/`v025-02` seguem parados com dados preservados; Beta 3 intocado. **Limites de UI:** conferência visual com **catálogos vazios simulados e vídeos sintéticos**. Não testados: Docker/Dockge reais, Linux, HDR, Firefox/Safari, aparelho físico, leitor de tela, zoom 200%, acervos grandes. Histórico datado (28/12/2026, mantém-se como registro): a `0.2.0-beta.3` foi **entregue e publicada como pré-release privada** com código-fonte e imagem Docker privada — commit `395915a` na `main` do repositório (privado à época), tag `v0.2.0-beta.3`, [release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3) sem assets, CI verde em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)); com autorização explícita, a imagem da beta.3 foi publicada no pacote privado do GHCR do projeto (tags `v0.2.0-beta.3`/`latest`, workflow `publish-ghcr-current.yml`, [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)) e, no mesmo dia, em cópia no pacote público (run 52367134349, conferido na release em 29/12/2026); o pacote histórico da 0.1 segue intacto. A tag `v0.2.0-beta.2` permanece como histórico, sem pré-release (CI [52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190): testes/integração e auditoria verdes; build da imagem e cenário E2E 18 falharam no Linux); a tag `v0.1.0` e sua imagem GHCR privada são registros da linha 0.1. Não descreva funcionalidades planejadas como se existissem. Funcionalidades listadas como "não implementadas" em `README.md`/`TASKS.md` continuam não implementadas até alguém codar e testar.

## Estrutura

```
apps/api        NestJS 11 (controllers em módulos por domínio: setup, auth, storage,
                libraries, uploads, inbox, media — inclui a rota de artes /api/artwork/:id —,
                stream, playback, catalog, admin)
apps/worker     BullMQ: import-upload, scan-library, reprocess-inbox, thumbnail (artes, 0.2.5), cleanup
apps/web        React 19 + Vite (features/ por domínio, pages/, components/ui = design system;
                rodada 07: Beta e Minimalista idênticas — ambas usam features/minimal
                (desenho da Beta 3: menu lateral fixável, "Buscar no acervo", "Olá",
                destaques rotativos, primeiro acesso); data-ui sempre minimal;
                uiVariant BETA/MINIMAL continua persistido; catálogo editorial e
                styles/beta.css removidos)
packages/database  Prisma schema + migrations
packages/shared    Contratos de tipos, permissões, parser de nomes de mídia, senha
packages/config    loadEnv validado (inclui NEXORA_CACHE_DIR)
packages/media     PathGuard, walk, ffprobe, miniaturas via FFmpeg, tus, legendas, Range, arquivos atômicos
packages/catalog   Registro de mídia, importação, disponibilidade, artes (src/artwork.ts), jobs, Inbox
scripts/           generate-env.mjs, integration.mjs, run-optional.mjs, version.mjs (sync),
                   check-image.mjs, check-ghcr-private.mjs (e os testes *.test.mjs da raiz)
compose.yaml       Único arquivo de instalação (4 serviços; build local da imagem nexora:<versão>)
infrastructure/docker  Dockerfile, entrypoint.sh, assemble-runtime.mjs, runtime-rules.mjs, smoke.cjs
tests/e2e          Playwright (playwright.config.ts na raiz; exige app em execução e estado limpo)
docs/              DOCKER.md, API.md, LICENSES.md
```

## Comandos

```sh
npm run build                 # pacotes + api + worker + web (web é tolerado via run-optional)
npm run typecheck             # tsc --noEmit em tudo
npm run lint / lint:fix       # ESLint 9 plano (eslint.config.mjs; foco em bugs, estilo fora)
npm test                      # unitários (vitest por workspace)
npm run test:integration      # integração REAL (exige PostgreSQL/Redis de teste e FFmpeg; apaga o banco de teste)
npm run test:e2e              # Playwright contra app em execução e estado limpo (ver DEVELOPMENT.md)
npm run prisma:migrate:dev    # gerar/aplicar migração em dev
npm run dev:api / dev:worker  # desenvolvimento; web: npm run dev -w @nexora/web
```

Node >= 24. A pasta `.github/workflows/` traz CI (`ci.yml`: lint, typecheck, testes, integração, E2E com Chromium, validação do `compose.yaml` único e build da imagem **sem publicar**, `npm audit`) e **três** workflows de publicação manuais: `publish-ghcr.yml` e `publish-download-image.yml` (**travados na tag `v0.1.0`**, preservados como histórico) e o novo `publish-ghcr-current.yml` (executa na `main`, exige `confirm`, tag SemVer ≥ 0.2 e CI verde; constrói, inspeciona, sobe stack de teste e publica no GHCR do projeto — o destino, privado ou público, conforme a autorização; a `v0.2.5` foi publicada no **pacote público** em 29/12/2026, run 52443560893). Registro histórico (linha 0.1): validados com actionlint 1.7.12 e executados com sucesso em 28/12/2026 (push `main` commit `5dac6e1`, tag `v0.1.0`; run da CI 52238077854 verde; run de publicação 52238662305 publicou a imagem `v0.1.0` como pacote **privado** no GHCR do projeto — repo/pacote PRIVATE e leitura anônima negada na verificação pós-push). **A linha 0.2 foi enviada ao repositório** (privado à época; `main` + tag `v0.2.0-beta.2`, mantida como histórico, sem pré-release); a CI dessa tag ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)) passou em testes/integração e auditoria, mas falhou no build da imagem (compilação web) e no cenário E2E 18 (menu com botão direito) no Linux. A **`0.2.0-beta.3`** foi entregue: commit `395915a` na `main` (privada à época), tag `v0.2.0-beta.3`, pré-release privada com código-fonte e imagem Docker privada ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets, editada para referir a imagem e o run) e CI verde em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)). Com autorização explícita, `publish-ghcr-current.yml` publicou a imagem como **pacote privado** no GHCR do projeto (tags `v0.2.0-beta.3`/`latest`; run [52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)); os demais pacotes do GHCR do projeto permanecem inalterados. Em 29/12/2026 o dono autorizou o push, a release pública de **código** `v0.2.5`, o repositório público (CI verde no envio: run 52439880882, commit `536486f`) **e a publicação da imagem no pacote público do GHCR** (`nexora:v0.2.5`/`:latest`, run 52443560893, com stack isolada validada no runner); novas publicações de imagens, deploy ou tocar nos demais pacotes continuam exigindo autorização explícita. A versão mora só no `package.json` raiz: rode `npm run version:sync` após alterá-la (replica em workspaces, lockfile e `compose.yaml`); `npm test` falha se houver divergência. Mantenha a barra local antes de qualquer push: `lint`, typecheck, testes e, quando o ambiente permitir, a integração (`test:e2e` exige app em execução e estado limpo). No Windows, parar API/worker antes de mexer no backend: rodar `prisma generate` com o app aberto falha com EPERM (binário em uso).

## Regras de qualidade (obrigatórias)

1. **Sem credenciais fixas.** Nada de senhas, tokens ou chaves em código, exemplos, testes ou docs. Variáveis vêm de `packages/config`. O `.env` gerado por `scripts/generate-env.mjs` está fora do git.
2. **Sem dados fictícios.** Não invente catálogo, usuários, métricas, nomes de filmes ou "exemplos" de resposta que não venham do código/execução real. Em docs e testes, use fixtures obviamente sintéticas e declaradas como tal.
3. **Sem botões mortos.** Toda ação da interface chama uma rota real existente ou fica explicitamente desabilitada com explicação. Não crie UI que simula sucesso.
4. **Testes antes de concluir.** Rode `npm run typecheck`, `npm test` e os testes de integração/E2E quando o ambiente (banco/Redis/FFmpeg) permitir. Declare na entrega o que **não** foi testado — nunca afirme validação que não ocorreu.
5. **Migrações aditivas e versionadas.** `prisma migrate dev` gera a pasta em `packages/database/prisma/migrations`. Nunca edite migração aplicada; nunca apague colunas de fase anterior sem plano de downgrade aditivo (padrão atual: `NOT NULL` só com default, CHECKs explícitos). O schema carrega tabelas reservadas para fases futuras (TranscodeSession, WatchRoom, Notification, Backup) — não as "limpe".
6. **Contratos API/frontend:** ver abaixo. Qualquer mudança de forma de resposta exige atualizar os três lados + testes.
7. **Idioma pt-BR** em mensagens de usuário, erros, logs apresentados e documentação. Código (identificadores) em inglês.
8. **Escopo pequeno.** Uma entrega por mudança coesa; não refatore módulos vizinhos "de quebra".
9. **Sem Docker socket, sem containers privilegiados.** Nada de `/var/run/docker.sock` em compose, `privileged: true` ou `--net=host` sem justificativa revisada.
10. **Não publique nada** (GHCR, npm, GitHub Pages, releases, issues) sem autorização explícita do dono do projeto. Não faça commit sem solicitação.
11. **Design da interface.** Em qualquer mudança de interface, carregue a skill `frontend-design` antes de editar. Se ela não estiver disponível, avise.

## Onde estão os contratos (fonte da verdade)

| Contrato | Local |
|---|---|
| Tipos de API/enums compartilhados | `packages/shared/src/types.ts` (espelha enums do Prisma) |
| Permissões e papéis padrão | `packages/shared/src/permissions.ts` |
| Rotas, guards e DTOs reais | `apps/api/src/**` (controllers + decorators `RequirePermissions`) |
| Formato de erro | `apps/api/src/core/errors.ts` + `core/exception.filter.ts` (`{error:{code,message,details?}}`) |
| Tipos do frontend | `apps/web/src/lib/types.ts` (cópia deliberada do contrato, para o bundle não depender de CJS — manter em sincronia com `shared`) |
| Schema do banco | `packages/database/prisma/schema.prisma` |
| Fila/jobs | `packages/catalog/src/jobs.ts` (fila `nexora`, `dedupeKey`, MAX_ATTEMPTS) |

Ao adicionar endpoint: controller + guard de permissão + tipo em `shared` **e** em `web/src/lib/types.ts` + entrada em `docs/API.md` + verificação no Swagger.

## Cuidados de segurança específicos deste repo

- Streaming e leitura de arquivos **sempre** por `PathGuard` (`packages/media/src/paths.ts`): caminho vem do banco, revalidado contra `NEXORA_MEDIA_ROOTS`, sem seguir symlink para fora, checado a cada acesso. Não crie rota que abra caminho informado pelo cliente.
- ffprobe roda via `execFile` sem shell, com `-protocol_whitelist file` — não remova a whitelist nem adicione protocolos.
- Setup e admin usam advisory locks do PostgreSQL (`pg_advisory_xact_lock`); as travas de upload/Inbox são **em memória** — a API deve rodar em instância única. Documente qualquer nova trava.
- Senhas: argon2id com semáforo (`ARGON2_CONCURRENCY`); sessões: token opaco, hash SHA-256 no banco, cookie `HttpOnly`+`SameSite=Lax`+`Secure` condicional. O guard global valida `Origin` em métodos não seguros — não torne rotas `@Public()` sem necessidade real.
- Erros nunca vazam caminhos absolutos do servidor nem hashes; mensagens de falha de jobs são genéricas (detalhes ficam no log do worker).
- Não exponha `GET /api/setup/status` com `availableRoots` depois do setup (já é condicionado); mantenha esse comportamento.
- Swagger (`/api/docs`) é público por decisão atual (rede local/VPN). Se endurecer, documente em `SECURITY.md`.

## Ferramentas que ainda não existem

Transcodificação, HLS, **metadados externos e artes externas** (TMDB/AniList — as artes *locais* geradas do próprio vídeo já existem desde a 0.2.5: job `THUMBNAIL`, cache `NEXORA_CACHE_DIR/thumbnails` e rota `/api/artwork/:id`; o pendente é o provedor remoto), WebSocket, backup, 2FA, controle parental. Se uma tarefa pedir para "terminar" uma delas, confirme o escopo com o dono; não entregue stubs apresentados como conclusão.
