# AGENTS.md — instruções para agentes de código

Este arquivo orienta agentes de IA e robôs que trabalham neste repositório. A fonte da verdade é **o código**; a documentação descreve o estado atual e pode atrasar. Em caso de divergência, o código vence — e a divergência deve ser reportada, não "corrigida" silenciosamente na documentação.

## Regra permanente — avaliação local limpa de cada versão (desde 0.2.0-beta.2)

- Separe o ambiente de desenvolvimento, o de testes automatizados e o de avaliação. Cada versão deve ser entregue em **um ambiente de avaliação novo**, criado **depois** dos testes, com banco, fila Redis, sessões, caches, configuração, caminhos de mídia e uploads inéditos. Use nomes de projeto, volumes e diretórios exclusivos por versão e execução. Não reutilize `.env`, cookies, dados ou chaves de instalações anteriores; use uma origem local nova para isolar também o armazenamento do navegador.
- Não apague nem redefina o ambiente anterior para obter uma instalação limpa. Nunca apague mídias originais, bancos ou volumes existentes. Não faça limpeza global do Docker. Se um caminho ou nome já estiver em uso, escolha outro. Valide migrações em uma cópia de teste separada.
- No ambiente entregue, não rode seeds, integração ou E2E. Não crie administrador, sessão, biblioteca personalizada nem mídia e não conclua o assistente. Apenas **Não classificados** deve ser criada automaticamente no momento apropriado da configuração. Uma atualização de instalação existente é um fluxo separado: deve preservar todos os registros e arquivos.
- Antes da entrega, confirme por leitura a versão, saúde, `needsSetup: true`, catálogo e contas vazios, e a tela inicial de `/setup`. Registre os resultados, o endereço de loopback e as limitações em `docs/TASKS.md`. Escute somente na máquina local. Não faça publicação, push, túnel nem deploy externo.

## Estado do projeto

O Nexora está abaixo da 1.0. Versão atual: **`0.4.0`** no `package.json` raiz, workspaces, lockfile, `compose.yaml` e `compose.dockge.yaml`, publicada em 01/01/2027 (tag, release e imagem pública no GHCR). A anterior é a `0.3.0`. O que mudou em cada versão está em `docs/CHANGELOG.md`; não repita esse histórico em outros documentos.

## Caminho até a 1.0 (definido pelo dono em 30/12/2026)

Seguir esta ordem. Problema achado nos testes da 0.3.0 entra na versão do tema correspondente. Perda de dados, falha de segurança ou app que não abre podem furar a fila: avise o dono antes.

| Versão | Foco |
|---|---|
| 0.4 | Licença, Docker e HTTPS testados numa máquina de verdade (instalação e atualização), backup e restauração |
| 0.5 | Conversão de vídeo (MKV/HEVC), troca de áudio (dublado/original) e legendas embutidas |
| 0.6 | Correções do que os primeiros usuários encontrarem |
| 1.0-rc | Nada novo, só correções, por cerca de 4 semanas |
| 1.0 | Somente se o período da rc passar sem perda de dados nem erro grave |

Ficam para depois da 1.0: apps de TV, salas para assistir junto, chat, plugins e uso offline. Onde o `docs/ROADMAP.md` divergir, vale esta ordem.

## Estrutura

```
apps/api        NestJS 11 (controllers em módulos por domínio: setup, auth, storage,
                libraries, uploads, inbox, media — inclui a rota de artes /api/artwork/:id —,
                stream, playback, catalog, admin, tmdb — 0.2.6: painel/credencial cifrada,
                busca/vínculo por obra, jobs METADATA na fila da própria API,
                imagens em /cache tmdb + tmdb-preview, /api/metadata/preview/:file —,
                tvmaze — 0.2.7: séries sem chave (consentimento próprio), busca/vínculo por
                obra, remakes, /api/metadata/tvmaze-preview/...; media/loose-episodes
                junta "filmes" soltos à série —,
                metadata — 0.2.8: motor multi-provedor sem chave (providers anilist/jikan/
                kitsu/wikidata; engine/processor/settings/images/cache-store), fila própria
                nexora-metadata-engine (jobs METADATA engine:'v2'; consumida pela API, não
                pelo worker) com manutenção horária, consentimento/painel admin/metadata,
                rotas /api/media/:id/metadata*, artes /cache anilist|kitsu|jikan|wikidata +
                engine-preview (servidas por /api/artwork/:id e /api/metadata/engine-preview/...))
apps/worker     BullMQ: import-upload, scan-library, reprocess-inbox, thumbnail (artes, 0.2.5;
                0.2.8: extractRepresentativeThumbnail inteligente),
                cleanup (METADATA/TMDB é da API desde a 0.2.6, não do worker; 0.2.8: a fila
                do motor nexora-metadata-engine também é da API)
apps/web        React 19 + Vite (features/ por domínio, pages/, components/ui = design system;
                rodada 07: Beta e Minimalista idênticas — ambas usam features/minimal
                (desenho da Beta 3: menu lateral fixável, "Buscar no acervo", "Olá",
                destaques rotativos, primeiro acesso); data-ui sempre minimal;
                uiVariant BETA/MINIMAL continua persistido; catálogo editorial e
                styles/beta.css removidos; 0.2.6: features/tmdb — painel de credencial/consentimento
                com atribuição e tmdb-logo.svg local, painel por obra;
                0.2.7: features/tvmaze + LooseEpisodes — painel unificado Administração →
                Metadados (TVmaze primeiro, TMDB opcional), atribuição CC BY-SA;
                0.2.8: painel Administração → Metadados e provedores (rota admin/metadata),
                "Corrigir identificação" no menu/obra (sugestões, busca, agrupar × separar,
                histórico com restaurar, desvincular), passo de autorização no assistente)
packages/database  Prisma schema + migrations (0.2.8: 20270103000000_metadata_engine — aditiva:
                enum EpisodeSpecial, MediaItem.studios/countries, Episode.originalTitle/filler/
                recap/special/rating/ratingSource, MetadataField/MetadataHistory/MetadataCacheEntry)
packages/shared    Contratos de tipos, permissões, parser de nomes de mídia, senha
packages/config    loadEnv validado (inclui NEXORA_CACHE_DIR)
packages/media     PathGuard, walk, ffprobe, miniaturas via FFmpeg, tus, legendas, Range, arquivos atômicos
packages/catalog   Registro de mídia, importação, disponibilidade, artes (src/artwork.ts), jobs, Inbox
scripts/           generate-env.mjs, integration.mjs, integration-tmdb.mjs (0.2.6; TMDB simulado),
                   integration-tvmaze.mjs (0.2.7; TVmaze simulado), integration-metadata.mjs (0.2.8;
                   motor multi-provedor sem chave vs simuladores em loopback; roteiro incluído no
                   integration.mjs), run-optional.mjs, version.mjs (sync),
                   check-image.mjs, check-ghcr-private.mjs (e os testes *.test.mjs da raiz)
compose.yaml       Instalação (1 serviço; build local da imagem nexora:<versão>)
compose.dockge.yaml  O mesmo serviço com a imagem pronta do GHCR
infrastructure/docker  Dockerfile, entrypoint.sh, unico.mjs (supervisor do contêiner único:
                   PostgreSQL, Redis, API e worker; "nexora-ctl pausar|retomar|saude"), pg_hba.conf, assemble-runtime.mjs, runtime-rules.mjs, smoke.cjs
tests/e2e          Playwright (playwright.config.ts na raiz; exige app em execução e estado limpo)
docs/              DOCKER.md, API.md, LICENSES.md, ARCHITECTURE.md, DEVELOPMENT.md, ROADMAP.md, TASKS.md, CHANGELOG.md
.github/           CONTRIBUTING.md, SECURITY.md e os workflows
```

## Comandos

```sh
npm run build                 # pacotes + api + worker + web (web é tolerado via run-optional)
npm run typecheck             # tsc --noEmit em tudo
npm run lint / lint:fix       # ESLint 9 plano (eslint.config.mjs; foco em bugs, estilo fora)
npm test                      # unitários (vitest por workspace)
npm run test:integration      # integração REAL (exige PostgreSQL/Redis de teste e FFmpeg; apaga o banco de teste)
npm run test:e2e              # Playwright contra app em execução e estado limpo (ver docs/DEVELOPMENT.md)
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
11. **Design da interface.** A interface é neutra e a cor vem das capas: sem gradientes, brilhos, desfoque, ícones decorativos, rótulos em caixa alta nem animação de entrada. Um destaque sólido (`--accent`), Archivo como única fonte, sombra só no que flutua. Textos curtos, com plural certo e sem travessões de efeito. Em qualquer mudança de interface, carregue a skill `frontend-design` antes de editar. Se ela não estiver disponível, avise.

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
- Swagger (`/api/docs`) vem desligado em produção (`NEXORA_API_DOCS`).
- Servidor aberto à rede exige o código do log na configuração inicial (`setup-code.ts`). Não crie caminho que o contorne.

## Ferramentas que ainda não existem

Transcodificação, HLS, **logotipos e coleções** vindos de provedores (o motor oferece apenas obras relacionadas; trailer só via AniList), **provedores externos que exigem credencial ainda não integrados** (além do TMDB), WebSocket, backup agendado ou pela interface (há `scripts/backup.sh` e `restore.sh` desde a 0.4.0), 2FA, controle parental. Metadados e artes de outras fontes **deixaram de ser inexistentes**: desde a **0.2.8** há o **motor multi-provedor sem chave** (`apps/api/src/metadata` — **AniList**, **Jikan** e **Kitsu** para animes; **Wikidata + Wikipédia** para filmes/séries), com consentimento próprio, fila `nexora-metadata-engine`, cache `anilist/`/`jikan/`/`kitsu/`/`wikidata/` + `engine-preview/` e rotas `/api/admin/metadata*`, `/api/media/:id/metadata*`, `/api/metadata/engine-preview/:provider/:file`; coberto por integração/E2E com **provedores simulados** + sondas reais pontuais de AniList, Kitsu e Wikidata/Wikipédia (**Jikan não validado ao vivo**) (o **TMDB foi implementado na 0.2.6**: módulo `apps/api/src/tmdb`, credencial pessoal + consentimento, jobs `METADATA`, cache `tmdb`/`tmdb-preview`, rotas `/api/admin/tmdb*`, `/api/media/:id/tmdb*`, `/api/metadata/preview/:file`; coberto por integração com **TMDB simulado — nunca com credencial real**; o **TVmaze foi implementado na 0.2.7** para séries: `apps/api/src/tvmaze`, **sem chave** com consentimento próprio, painel unificado **Administração → Metadados**, `/api/admin/tvmaze*`, `/api/media/:id/tvmaze*`, `/api/media/:id/loose-episodes`, cache `tvmaze`/`tvmaze-preview`, atribuição CC BY-SA; simulado na integração/E2E + 2 opcionais contra a API real passaram). Se uma tarefa pedir para "terminar" uma delas, confirme o escopo com o dono; não entregue stubs apresentados como conclusão.
