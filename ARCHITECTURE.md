# Arquitetura do Nexora

Documento do estado do código na **0.3.0** (pré-1.0). Registros datados abaixo descrevem versões anteriores.

## Visão geral

Monorepo npm workspaces com três aplicações e cinco pacotes:

```
nexora/
├── apps/
│   ├── api/        NestJS 11  — HTTP, setup, auth, catálogo, uploads tus, streaming, artes, admin
│   ├── worker/     BullMQ     — importação, varredura, reanálise, miniaturas/capas, limpeza
│   └── web/        React 19   — SPA (Vite 7, Tailwind 4) com opção de interface (MINIMAL/BETA) hoje idêntica
├── packages/
│   ├── database/   Prisma 6 + migrações PostgreSQL
│   ├── shared/     tipos de contrato, permissões, parser de nomes, regras de senha
│   ├── config/     loadEnv validado (usado por API e worker; inclui `NEXORA_CACHE_DIR`)
│   ├── media/      PathGuard, walk, FFprobe, miniaturas FFmpeg, tus, legendas, Range, arquivos, progresso
│   └── catalog/    regras de domínio: registro, importação, disponibilidade, artes, jobs, Inbox
├── scripts/        generate-env.mjs, integration.mjs, run-optional.mjs, version.mjs
├── compose.yaml    arquivo único de instalação (4 serviços; build local, sem registro)
└── infrastructure/docker/  Dockerfile, entrypoint.sh, assemble-runtime.mjs,
                            runtime-rules.mjs, smoke.cjs (escritos; NÃO executados em Docker até agora)
```

```mermaid
flowchart LR
    Browser[Navegador SPA] -->|HTTP cookies| API[apps/api NestJS]
    API --> DB[(PostgreSQL Prisma)]
    API -->|produtor| Q[(Redis / BullMQ fila nexora)]
    W[apps/worker BullMQ] -->|consome| Q
    W --> DB
    W -->|ffprobe / ffmpeg / filesystem| FS[(Mídia em NEXORA_MEDIA_ROOTS)]
    W -->|miniaturas JPEG| CACHE[(NEXORA_CACHE_DIR)]
    API --> FS
    API -->|GET /api/artwork/:id| CACHE
```

A API também serve o build do frontend (`apps/web/dist`, se existir — `serveWeb` em `app.setup.ts`) e o Swagger. A fila é unidirecional: **só a API publica**; o único consumidor é o worker. **WebSocket não está implementado** — o frontend faz polling para uploads/jobs/Inbox.

## Aplicação `apps/api`

- NestJS 11 + Express 5; prefixo global `/api`; JSON body limitado a 256 kB.
- `configureApp` (`src/app.setup.ts`): helmet (sem CSP — SPA/Swagger; HSTS só com `NEXORA_PUBLIC_URL` em https), cookie-parser, CORS opcional expondo cabeçalhos tus, `trust proxy` numérico (`TRUST_PROXY`), `requestTimeout` do servidor = `NEXORA_REQUEST_TIMEOUT_SECONDS` (padrão 6 h), `keepAliveTimeout` 65 s.
- Guard global `AuthGuard` (`app.module.ts`): checagem de `Origin` em métodos não seguros (complemento ao `SameSite=Lax`), resolução da sessão pelo cookie `nexora_session`, exigência das permissões declaradas com `@RequirePermissions` (todas) / `@RequireAnyPermission` (qualquer uma); `@Public` libera.
- Filtro global (`core/exception.filter.ts`): envelope único `{error:{code,message,details?}}`; mapeia `AppError`, `MediaError`, `ImportError`, `QueueUnavailableError`, erros do Prisma; 500 nunca vaza detalhe.
- `RolesBootstrapService` garante papéis/permissões no boot, com backoff (idempotente).

Módulos (todos em `src/`): `setup`, `auth`, `storage`, `libraries` (inclui `destination.service.ts` — destino e pasta gerenciada de envio — e `system-library.ts` — biblioteca de sistema e pastas reservadas `.nexora-*`), `uploads`, `inbox`, `media` (catálogo, detalhe e — desde a 0.2.5 — `artwork.controller.ts`/`artwork.service.ts`: a rota autenticada `GET|HEAD /api/artwork/:id`), `stream`, `playback`, `catalog` (home/search/cards), `admin` (users/roles/sessions/overview/jobs/audit-logs/settings), `core` (prisma, redis, queue, env, audit, access, pagination, validation, errors). Fora do contêiner a API escuta `127.0.0.1` por padrão (`NEXORA_HOST`; dentro de contêiner detectado, `0.0.0.0`, ficando a exposição à cargo do mapeamento de portas).

## Aplicação `apps/worker`

Processo Node único com BullMQ `Worker` (fila `nexora`, concorrência `WORKER_CONCURRENCY`, 1–8). Jobs persistentes: sem worker, uploads ficam `PROCESSING` até ele voltar. Tratadores em `src/`:

- `import-upload.ts` — FFprobe, SHA-256, identificação por nome e **destino garantido** (`identifyForImport` nunca devolve null; parser em `packages/shared/src/media-name.ts`: SxxEyy, 1x02, "Série - 07", pastas `Temporada 03`, ano entre parênteses, numeração absoluta de anime → T1E125). `mode=auto` + biblioteca acessível → `importIntoLibrary` (**sem limiar de confiança**; `autoOrganize` só decide a política de nomes — `Título (Ano)/... `; séries sempre por temporada), publicação com `placeFile` (**hardlink quando no mesmo volume** — atômico e sem cópia; senão cópia para `.tmp` + rename sob trava de nome; exFAT/SMB sem hardlink usam rename), remove a origem só após commit no banco. Antes de importar, o catálogo da biblioteca é travado e varrido por duplicidade de **conteúdo** (mesmo tamanho + SHA-256): com política `SKIP` o envio é descartado como "já existe" (só o temporário do próprio upload sai, após confirmar no banco); com `REVIEW` (padrão) vira item da Inbox com conflito `DUPLICATE` marcado. Sem destino, acesso perdido durante o processamento, `mode=inbox` ou identificação insegura para a Inbox: item `NEEDS_REVIEW`/`MATCHED` na Caixa de Entrada (`confidence ≥ 0.8` decide só o selo), arquivo fica em `.incoming`. Após a importação confirmada no banco, enfileira o job `THUMBNAIL` do arquivo (`queueArtwork` em `context.ts` — falha ao enfileirar nunca derruba a importação).
- `scan-library.ts` — walk das pastas (`walkVideoFiles`, ignora ocultos/`.tmp`/`.part`/lixeiras de SO e as pastas reservadas `.nexora-*`, symlink só se o destino fica no limite, pula arquivos modificados há <5 s), indexa, atualiza técnico, reconhece faixas de áudio sidecar (só contadas; o player ainda não as reproduz), aponta duplicata de conteúdo que aponte para a mesma obra/episódio como conflito na Inbox, manda para a Inbox o que não identifica, preserva decisões manuais, reconcilia disponibilidade inclusive de obras **movidas** para outras bibliotecas cujos arquivos seguem na pasta (`reconcileFiles` por local), nunca move nem apaga arquivos. Desde a 0.2.5 também cuida das **artes**: arquivo recém-indexado entra na fila `THUMBNAIL`; conteúdo alterado reenfileira com `force`; para o acervo já indexado antes das miniaturas, faz **backfill** quando falta arte (`versionNeedsArtwork` — inclui recriar imagens apagadas do cache e capa/fundo de série que faltarem), suspensos 24 h para o arquivo cujo job mais recente **falhou de verdade** na extração (FAILED com `result.failed` nas últimas 24 h; `recentArtworkFailure`).
- `thumbnails.ts` — tratador do job `THUMBNAIL` (0.2.5): chama `generateArtworkForFile` (`packages/catalog/src/artwork.ts`), que extrai um quadro do próprio vídeo com FFmpeg (`packages/media/src/thumbnails.ts`: `execFile` sem shell, `-protocol_whitelist file`, momento pseudoaleatório **determinístico** entre 15% e 80% da duração via seed do item; fallback 5 s sem duração; uma nova tentativa em 0 s se a extração escolhida falhar) e grava `<cache>/thumbnails/<uuid>.jpg` nos presets 640×360 (`THUMBNAIL` do episódio), 1280×720 (`BACKDROP`) e 480×720 (`POSTER`, recorte central 2:3 do mesmo quadro). Série sem capa/fundo os ganha quando um episódio gera arte; `remoteUrl` nunca é substituído; a troca de linhas `Artwork` é serializada por advisory lock `nexora.artwork:<obra ou episódio>`. Nada gerado ⇒ job `FAILED` com `result.failed` (nunca "concluído" enganoso).
- `maintenance.ts` — `reprocess-inbox` (novo probe preservando edições do usuário via `userEdits`; um conflito `DUPLICATE` continua aguardando a decisão em vez de ser limpo) e `cleanup` (expira uploads parciais, reempurra jobs órfãos após queda do Redis, expurga jobs encerrados após `NEXORA_JOB_RETENTION_DAYS`, remove `.tmp` próprios com mais de 24 h e **imagens órfãs do cache** com mais de 1 h — `removeOrphanArtwork` só apaga nomes gerados pelo Nexora (UUID/temporários) sob `<cache>/thumbnails/` que nenhuma linha `Artwork` referencia; nada em `.incoming`/`.trash` é apagado automaticamente). O commit da Caixa de Entrada (`inbox.service.ts` na API) também enfileira `THUMBNAIL` após importar.
- Scheduler `cleanup` a cada 1 h (`upsertJobScheduler`) + execução no boot.

## Aplicação `apps/web`

React 19 + Vite 7 + Tailwind 4 + Radix UI + TanStack Query 5 + React Router 7 + framer-motion; `tus-js-client` para upload; `hls.js` importado sob demanda (pronto para um futuro HLS — o backend hoje só devolve `DIRECT_PLAY`).

- **Interface única.** A API ainda aceita `uiVariant` por compatibilidade, mas a interface não oferece mais a escolha (0.3.0).
- `src/app/router.tsx`: gates (`SetupGate`, `GuestGate`, `AuthGate`, `RequirePermission`) espelham as permissões da API apenas para UX — a autoridade é o backend.
- `src/features/setup`: assistente **rápido (4 etapas)** ou **avançado (11 etapas)**, progresso, validação em tempo real, ajuda, restauração de valores recomendados e resumo editável. O rascunho em `localStorage` não inclui a senha (`serializeDraft`). Com `skipAvailable && needsSetup`, a boas-vindas mostra o bloco "Modo de teste" (painel tracejado, ícone de frasco) com o botão **"Pular configuração (modo de teste)"** (`SkipSetup.tsx`; some se a API não enviar `skipAvailable` — retrocompatível, e nunca aparece em produção/E2E com o gate desligado). O sucesso (`POST /api/setup/skip`) abre `SkippedSetup.tsx` — "Conta de teste criada" com "E-mail de teste"/"Senha de teste" somente leitura, "Copiar e-mail"/"Copiar senha" (sem área de transferência disponível, o texto é **selecionado** para cópia manual), aviso "Guarde estes dados: a senha não será mostrada novamente." e "Entrar no Nexora" (o cookie já veio na resposta; a sessão/status são relidos). **Nada de credenciais em `localStorage`/`sessionStorage`/URL.** A nova trava `setupHoldKey`/`useSetupHold` (`features/auth/session.ts`, usada em `guards.tsx`/`SetupPage`) mantém o assistente na tela mesmo se o status for relido, para não redirecionar antes de o usuário ver/salvar a senha; erros 403/409/429 aparecem no bloco sem quebrar o assistente (409 relê o status e sai do setup).
- `ui` (consultas de preferências) e o shell único em `features/minimal/*` (desenho da Beta 3; `features/beta/*` e `styles/beta.css` foram removidos na rodada 07). Os testes vivem em `minimal/minimal.test.tsx` (menu fixável, destaques rotativos, primeiro acesso).
- `uploads`: UploadManager fora do React e **painel flutuante minimizável**. A navegação continua durante os envios. Blocos de 64 MiB; limite de 1–4 envios simultâneos (padrão 2), salvo no navegador e compartilhado pelas contas da mesma origem. Permite pausar, continuar, cancelar e reprocessar. Consulta em lote, até 200 envios salvos localmente por usuário e listagem de até 500 no servidor.
- `destinations.ts` aplica a prioridade cartão → rota → padrão → sistema. `useFileDrop` percorre pastas soltas por arraste e avisa sobre arquivos vazios ou incompatíveis. O diálogo "Envio manual" começa no modo de revisão da Caixa de Entrada; `inbox` destaca conflitos de duplicidade.
- `libraries`: ordem local por arraste ou setas, por navegador e usuário. O cartão da biblioteca de sistema sinaliza a proteção. A exclusão de biblioteca com obras exige transferência prévia.
- `media`: cartões, fileiras, detalhe, edição e seleção na página atual. A API aceita até 500 obras por operação. A interface oferece "Mover", "Editar em lote" e arraste entre bibliotecas. Desde a 0.2.5 consome as **artes reais**: a lista de episódios mostra a `stillUrl` real do vídeo com placeholder de **inicial do título** quando falta imagem (fallback em gradiente); o destaque do início usa as capas/fundos gerados. Início/detalhe fazem **refetch limitado enquanto faltam artes** (2,5 s; até 8/12 tentativas) e a administração resume jobs de miniatura ("N imagens geradas", "N sem imagem"). `hueFrom` vive em `features/libraries/logic.ts`.
- `player` (atalhos, legenda, velocidade, PiP, próximo episódio via `nextEpisode`, novas tentativas e gravação serializada de progresso), `admin` e `auth`. As preferências de conta incluem biblioteca padrão, ocultar "Não classificados" quando vazia e política de duplicados (`PATCH /api/auth/preferences`; `defaultLibraryId=null` = usar a de sistema).
- Design system em `src/components/ui` (importação direta; sem barrel) + tokens em `src/styles/index.css` (tema escuro, paleta de destaque em `ACCENT_COLORS`).
- Apresentação da versão: selo BETA (`VersionLabel`) e aviso de desenvolvimento em login/wizard/Configurações/Sobre/admin; `versionName` vem da API (health e setup status).
- `src/lib/types.ts` duplica deliberadamente o contrato de `@nexora/shared` (evita CJS no bundle) — **manter em sincronia**.
- PWA parcial: `manifest.webmanifest` existe; **não há service worker** (sem offline).

## Modelo de dados (Prisma / PostgreSQL)

`packages/database/prisma/schema.prisma` + 6 migrações versionadas, todas aditivas (`20261227000000_init`, `20261228000000_media_pipeline`, `20261229000000_processing_job_target_index`, `20261230000000_ui_variant`, `20261231000000_default_accent_color`, `20270101000000_system_library_preferences`). Bancos da 0.1.0 aplicam as novas com `prisma migrate deploy` sem perda: `ui_variant` acrescenta `UserPreference.uiVariant` (enum `MINIMAL|BETA`, nullable = segue o padrão do servidor); `default_accent_color` muda apenas o default da coluna `accentColor` para `#397BFF` (valores gravados não são reescritos); `system_library_preferences` cria `Library.isSystem` (índice único parcial: só uma biblioteca de sistema), `UserPreference.defaultLibraryId` (FK `SET NULL`; null = usar a de sistema), `hideEmptySystemLibrary` e `duplicatePolicy` (`REVIEW|SKIP`, default `REVIEW`) — nada apaga dados e o catálogo existente fica intacto.

```mermaid
erDiagram
    User }o--|| Role : possui
    Role }o--o{ Permission : tem
    Role }o--o{ Library : "LibraryAccess"
    Library ||--o{ LibraryFolder : pastas
    LibraryFolder }o--|| StorageLocation : local
    Library ||--o{ MediaItem : obras
    MediaItem ||--o| Movie : filme
    MediaItem ||--o| Series : serie
    Series ||--o{ Season : ""
    Season ||--o{ Episode : ""
    MediaItem ||--o{ MediaVersion : versoes
    Episode ||--o{ MediaVersion : versoes
    MediaVersion ||--o{ MediaFile : arquivos
    MediaVersion ||--o{ AudioTrack : ""
    MediaVersion ||--o{ SubtitleTrack : ""
    MediaVersion ||--o{ Chapter : ""
    UploadSession ||--o| InboxFile : origem_upload
    StorageLocation ||--o{ InboxFile : origem_disco
    InboxFile }o--o| MediaItem : importado
```

- **Obra → versão → arquivo**: `MediaItem` (ou `Episode`) tem `MediaVersion` (label, resolução, duração, preferência) e cada versão aponta para `MediaFile` (local + `relativePath`, bytes, checksum, codec, probe JSON). Isso permite a mesma obra em discos diferentes e múltiplas versões.
- **Upload/Inbox**: `UploadSession` (tus; status, offsets, expiração, modo AUTO/INBOX) gera `InboxFile`; arquivos achados no armazenamento também viram `InboxFile` (CHECK: origem é upload **ou** local, nunca ambos). `ImportJob` liga item→tentativas.
- **Progresso/histórico**: `PlaybackProgress` (chave: usuário+tipo+obra/episódio; concluído em ≥95% — `COMPLETION_RATIO`) e `PlaybackHistory` (sessões de 30 min de inatividade). `Favorite`, `Watchlist`, `Rating` (tabela pronta, sem UI).
- **Jobs**: `ProcessingJob` com `dedupeKey` única enquanto ativo (evita scan duplicado) e índices `(status,createdAt)` e `(type,targetId,createdAt)`.
- **Acesso**: `Role`/`Permission`/`RolePermission` + `LibraryAccess` por papel. Papéis padrão: Administrator, Content Manager, User, Guest, Kids (`packages/shared/src/permissions.ts`). A biblioteca de sistema **Não classificados** (`Library.isSystem`, uma por banco, protegida contra exclusão, renomeação, troca de tipo e pastas) é **compartilhada**: `LibraryAccess` do Administrator e de todo papel com `media.upload`, sincronizado na criação/edição de papel (`syncSystemAccess`); papéis que não enviam (Guest/Kids) não a recebem. Pasta reservada `.nexora-unclassified` — prefixo `.nexora-` é vetado como pasta manual de qualquer biblioteca e ignorado pelos scans alheios.
- **Reservados para fases futuras (sem rotas/UI)**: `Collection`, `Person/Credit`, `Genre/Tag/Category` (gêneros já são usados via texto nos itens; tabelas auxiliares), `TranscodeSession`, `WatchRoom`, `Notification`, `Backup`, `ExternalMetadata`, `Artwork` para provedores externos (hoje só recebe as miniaturas geradas dos próprios vídeos).
- Busca: `MediaItem.searchText` com índice GIN `pg_trgm` (extensão criada na migração init).

## Fluxos principais

### Setup atômico

`GET /api/setup/status` (público; só expõe raízes de mídia **antes** de completar; devolve `skipAvailable` = setup pendente **e** modo de teste ativo) → `POST /api/setup` (público, RateLimiter 20/10 min por IP). Dentro de uma única transação ($transaction, timeout 30 s): `pg_advisory_xact_lock('nexora.setup')` serializa concorrentes → dupla checagem do flag `setup.completed` → seed de papéis → cria admin, settings, StorageLocations, Libraries/Folders com `LibraryAccess` → **depois das bibliotecas escolhidas** garante a de sistema (`ensureSystemLibrary`, sob advisory lock próprio; usa um local gravável recém-cadastrado ou raiz permitida, sem seguir links) → sessão + auditoria → **só então** cria pastas no disco (com registro para desfazer; `removeCreated` usa `rmdir` de pastas vazias). Primeira pessoa autenticada = administradora. Em instalação já configurada (upgrade), nada é criado antes do setup: a biblioteca de sistema aparece no boot do verificador de papéis ou na primeira necessidade de destino (`DestinationService.systemLibraryId`), idempotente, sem tocar nas bibliotecas e mídias existentes.

**Pular configuração — modo de teste (0.2.5; só desenvolvimento/testes):** `POST /api/setup/skip` (sem corpo; público durante o setup, **mesmo** RateLimiter 20/10 min e validação de `Origin` do guard) responde 201 `SetupSkipResponse` `{ user, credentials: { email, password } }` + cookie de sessão. Executa `SetupService.skip` sob a **mesma** `pg_advisory_xact_lock('nexora.setup')` (dois cliques simultâneos → um 201, um 409): cria o admin **"Administrador de testes"** com e-mail fixo `admin@nexora.local` (não é segredo) e **senha forte aleatória** — gerada como `Aa1!` + 18 bytes base64url (~28 caracteres), **guardada apenas como hash argon2**, nunca em log/auditoria e **devolvida uma única vez** —, as settings padrão (`server.name` "Nexora", `server.language` "pt-BR", `setup.completed` com `skipped: true`, sem variante de UI → Minimalista), a biblioteca de sistema **Não classificados** com pasta gerenciada `.nexora-unclassified` no primeiro local/raiz de mídia **gravável** (cadastra um `StorageLocation` se ainda não houver), sessão e auditoria `setup.skipped`. Erros: **403 `SETUP_SKIP_DISABLED`** (modo desligado), **409 `SETUP_ALREADY_COMPLETED`** (já configurado, inclusive após setup normal), **429** (rate limit). Gate: `env.setupSkip` vem de `NEXORA_SETUP_SKIP` (`packages/config`, bool estrito; valor inválido falha a configuração; ausente → `true` fora de produção, `false` em produção; Compose repassa `${NEXORA_SETUP_SKIP:-false}`). Se a resposta se perder, o setup fica concluído com uma senha que ninguém viu (para testes: criar outro perfil). Contrato `SetupSkipResponse` em `packages/shared/src/types.ts`; a UI espelha `SetupStatus.skipAvailable?` em `apps/web/src/lib/types.ts`.

### Autenticação e sessão

Login argon2id (64 MiB/3 iterações, semáforo `ARGON2_CONCURRENCY`) → token opaco de 32 bytes (base64url); o banco guarda `SHA-256(token)` (`Session.tokenHash` único). Cookie `nexora_session`: `HttpOnly`, `SameSite=Lax`, `Secure` quando `COOKIE_SECURE=true` ou `NEXORA_PUBLIC_URL` em https, TTL `SESSION_TTL_DAYS` (30). Bloqueio progressivo por conta: 5 falhas→1 min, 8→5 min, 11+→15 min; contador zera no sucesso ou reset de senha pelo admin; limiter extra 20 tentativas/15 min por IP. Respostas timing-uniformes com dummy hash. Dispositivos nomeados reutilizados por usuário.

### Upload tus (retomável) com reserva de espaço

`POST /api/uploads` valida `Tus-Resumable`, `Upload-Length` (≤ `NEXORA_MAX_UPLOAD_BYTES`), `Upload-Metadata` (parser estrito em `packages/media/src/tus.ts`), nome de arquivo sem caminho, extensão de vídeo suportada, modo `auto|inbox`, `duplicatePolicy` (`REVIEW|SKIP`; ausente, vale a preferência da conta) e biblioteca visível — **destino explícito sem acesso é recusado (nunca trocado)**; sem destino, o servidor resolve biblioteca padrão → de sistema e cai para `inbox` — e exige que **o arquivo inteiro** caiba no espaço livre menos a reserva (`statfs`; `NEXORA_UPLOAD_RESERVE_BYTES`, padrão 512 MiB; 507 quando não; `DestinationService.prepare` também recusa 507 quando a pasta do destino não comporta o arquivo e cria a pasta gerenciada que faltar). Um envio retomado só continua enquanto o dono puder ver o destino. Grava `.partial/<uuid>.part`, linha `UploadSession` com expiração. `PATCH` exige `Content-Length` (chunked → 411), offset igual ao atual (409 com o offset real no header), nunca excede o total (413); grava em `r+` com sync; conexão caída mantém os bytes. Trava em memória por upload (segunda escrita simultânea → 423; **por isso, instância única da API**). Ao completar: rename para `.incoming/<uuid>.bin`, verificação de tamanho, status `PROCESSING`, job `IMPORT` na fila (falha do Redis marca FAILED recuperável por "reprocessar"). `HEAD` devolve offset real do arquivo (reconcilia com o banco); `DELETE` termina (terminations); cliente usa blocos de 64 MiB.

### Importação automática × Caixa de Entrada

**Destino de um envio (sem modal), em ordem de prioridade:** o **cartão** onde o arquivo foi solto → a **biblioteca aberta** na rota → a **biblioteca padrão** da conta (`defaultLibraryId`) → a biblioteca de sistema **Não classificados**; sem nenhuma, o arquivo vai para a Caixa de Entrada. O destino apontado pelo usuário nunca é substituído em silêncio: biblioteca inexistente/sem acesso aborta o envio (o servidor decide na criação quando a lista do navegador ainda não chegou). A cadeia espelhada vale no backend: sem `libraryId`, `POST /api/uploads` usa a padrão (se ainda autorizada) ou a de sistema; um destino garantido ganha pasta gerenciada `.nexora-libraries/<id>` sob demanda e, se ela não comportar o arquivo, o envio é recusado **antes** de começar (507); destino offline não impede o envio — o worker mantém o item na Inbox até reprocessamento. `mode=auto` não exige `autoOrganize` nem confiança mínima (ver `apps/worker`): o destino decide e `identifyForImport` sempre produz uma obra (nome limpo ou "Vídeo sem título", nunca agrupada por acaso; filme sem ano só vira nova versão com duração equivalente). Na Caixa de Entrada, `confidence ≥ 0.8` distingue `MATCHED` de `NEEDS_REVIEW`; duplicidade de conteúdo vira conflito `DUPLICATE` (`REVIEW`) ou descarte (`SKIP`). O **Envio manual** (dialog "Envio manual") é o caminho de revisão: manda para a Inbox, e organizar automaticamente é escolha explícita.

Varredura de biblioteca (SCAN) percorre as pastas **sem mover nada**: indexa o que identifica, coloca o resto na Inbox (conteúdo idêntico apontando para a mesma obra/episódio vira conflito), preserva decisões manuais do usuário (itens ignorados só voltam se o arquivo mudou; sugestões editadas não são sobrescritas) e reconcilia disponibilidade — inclusive a de obras movidas cujos arquivos estão em pastas de outras bibliotecas.

### Movimentação lógica e operação em massa

`POST /api/libraries/move` (biblioteca destino visível + `library.manage`) move **até 500** obras de uma vez mudando apenas a vinculação da obra à biblioteca: ids, versões, arquivos, legendas e histórico permanecem; nada é copiado, movido no disco ou apagado. As bibliotecas envolvidas são travadas por advisory lock e as obras relidas sob trava (mudança concorrente → 409). `PATCH /api/libraries/batch` (`media.edit_metadata`, mesma seleção ≤ 500) aplica ano, classificação e sinopse em massa. `DELETE /api/libraries/:id?transferTo=` exige biblioteca vazia **ou** transfere antes as obras e os pendentes da Inbox para o destino escolhido; a biblioteca de sistema não pode ser excluída. Na interface: seleção múltipla com menu "Mover"/"Editar em lote", arraste de obras sobre cartões e ordem dos cartões de biblioteca guardada em `localStorage` (por navegador e usuário — a API não persiste ordem).

### Artes geradas (0.2.5)

Fluxo: importação/scan/commit da Caixa de Entrada enfileiram `THUMBNAIL` (prioridade baixa) → o worker extrai **um quadro do próprio vídeo** com FFmpeg (`execFile` sem shell, `-protocol_whitelist file`; tempo determinístico por seed entre 15% e 80% da duração, fallback 5 s, nova tentativa em 0 s) → grava `<NEXORA_CACHE_DIR>/thumbnails/<uuid>.jpg` nos presets still 640×360, fundo 1280×720 e pôster 480×720 (recorte central 2:3 do mesmo quadro da capa) e substitui a linha `Artwork` sob advisory lock, sem nunca tocar em arte externa (`remoteUrl`). A API expõe `GET|HEAD /api/artwork/:id` (`library.view` + visibilidade por biblioteca; só arte local com `localPath` no padrão estrito `thumbnails/<uuid>.jpg`; JPEG com `Cache-Control: private, max-age=604800, immutable`; 404 sem vazar caminhos), e `posterUrl`/`backdropUrl`/`stillUrl` passam a apontar para essa rota quando há arte gerada. Consequências honestas: **acervo já indexado só ganha imagens após Escanear**; cache apagado se recria pelo **Escanear** (ou mudança de conteúdo); falha real de extração suspende o backfill automático daquele arquivo por 24 h; a limpeza horária remove órfãs próprias com mais de 1 h. Regras em `packages/catalog/src/artwork.ts`; extração em `packages/media/src/thumbnails.ts`; rota em `apps/api/src/media/artwork.*`.

### Streaming Direct Play

`GET /api/stream/files/:fileId` (permissão `playback.watch`; visibilidade por `LibraryAccess`): o caminho **vem do banco** e é revalidado a cada requisição com `PathGuard.resolveInside` contra o `StorageLocation` (traversal no banco → 404 sem vazar caminho). `sendFile` implementa Range manual (`parseRange`: 206 com Content-Range, 416 `bytes */size`, HEAD sem corpo, stream em pipeline que fecha na desconexão). Legendas: `GET /api/stream/files/:fileId/subtitles/:trackId.vtt` — apenas faixas **externas** em SRT/VTT (≤10 MiB, mesma pasta do vídeo), decodificadas (UTF-8/UTF-16LE/Windows-1252) e convertidas SRT→VTT em memória. Na prática: MKV/HEVC dependem do decodificador do navegador — sem transcodificação, podem não tocar.

### Progresso e histórico

`PUT /api/progress` valida posição/duração contra a duração do servidor (`computeProgress`; tolerância 5 s, duração ≤ 10 dias), marca concluído em ≥95%, e mantém `PlaybackHistory` com sessões (gap de 30 min; conclusão encerra a sessão; re-salvar logo após concluir não duplica). O player grava a cada 5 s e na saída, com gravações **serializadas** (sem corrida de offset). `GET /api/{media,episodes}/:id/playback` devolve `resume` para continuar e, em episódios, `nextEpisode` (id, título, temporada, número, duração e progresso do episódio seguinte disponível — `findNextEpisode` foi removido do frontend e a seleção vive no backend, `playable.service.ts`; especiais não emendam com temporadas regulares).

### Disponibilidade de disco

`StorageLocation.status` reflete leitura/escrita atuais; `verifyFilesystem` compara o `filesystemId` do device: mudou e **nenhum** arquivo conhecido está presente (NAS/disco desmontado) → local `UNAVAILABLE`, nada é marcado ausente, nada é gravado; algum arquivo presente → adota o novo id. `reconcileFiles` só alterna `AVAILABLE`/`UNAVAILABLE` — **nunca apaga registros**. Erros que não são ENOENT (ex.: permissão) não contam como "sumido".

### Jobs e fila

`enqueueJob` (`packages/catalog/src/jobs.ts`) cria o `ProcessingJob` com `dedupeKey` (type:targetId) única — corrida de scan devolve o job ativo (200 vs 202) — e publica no BullMQ (3 tentativas, backoff exponencial 3 s; `jobId` = id do banco, que é a fonte da verdade do status). Jobs `THUMBNAIL` saem com **prioridade baixa** (no BullMQ, jobs sem prioridade passam à frente dos priorizados): uma fila longa de miniaturas nunca atrasa envios, scans nem reanálises. `enqueueArtworkJob` trata o caso `force` (conteúdo alterado) sem perder o pedido na deduplicação: o job na fila passa a ser forçado; o que já está rodando libera a chave e ganha sucessor. Redis indisponível → 503 `QUEUE_UNAVAILABLE`; o `cleanup` reempurra jobs perdidos e retoma uploads órfãos.

### Frontend e design system

Tema escuro neutro com tokens Tailwind 4 em `src/styles/index.css`; composição das telas em `src/styles/minimal.css`. Uma família só, **Archivo** variável (OFL-1.1, servida localmente), estreita nos títulos (`font-stretch`). Destaque sólido escolhido pela pessoa (`--accent`, paleta `ACCENT_COLORS`, padrão `#ECEAE4`), sempre com texto `--color-on-accent`. Sem gradientes decorativos: a cor vem das capas. Sombra só no que flutua.

## Decisões e limitações registradas

| Decisão/limitação | Motivo |
|---|---|
| API em instância única | travas de upload e Inbox em memória; locks de setup/admin, catálogo e gravação de artes (`nexora.artwork:<obra ou episódio>`) usam advisory lock do PG (cross-process) mas as demais não |
| Sem transcodificação/remux/HLS (por ora) | v0.5 do roadmap; player já suporta a fonte HLS quando existir |
| Hardlink + rename para publicar cross-volume | atômico e barato quando no mesmo fs; em exFAT/SMB a publicação é por renomeação sob trava `.nexora-lock.tmp` |
| `.incoming`/`.trash` nunca apagados automaticamente | recuperação manual; `.trash` exige limpeza humana |
| SRT→VTT em memória ≤ 10 MiB | legendas reais raramente passam disso; evita streaming do parse |
| PostgreSQL/Redis internos no Compose | autocontenção do host; rede `backend` é `internal: true`, nada esposto |
| Um único `compose.yaml` com build local (via oficial da tag, fonte da verdade) | antes eram 4 arquivos de compose + `Dockerfile.download`; simplifica Dockge e dispensa registro na instalação padrão; worker reutiliza a mesma imagem. Desde a beta.3 há caminho alternativo documentado com a imagem pronta do **pacote privado** do GHCR do projeto (Compose sem `build:`, atualização via Update; ver docs/DOCKER.md) |
| `NEXORA_DATA_PATH` único para media/uploads/cache/transcode/backups | um ponto de montagem para o usuário; subpastas criadas automaticamente; só `config`, `postgres-data` e `redis-data` seguem volumes nomeados |
| Artes derivadas vivem só em `NEXORA_CACHE_DIR` (padrão `data/cache`; `/cache` no Docker), em `thumbnails/<uuid>.jpg` | são dados regeneráveis: apagou, o **Escanear** recria; o entrypoint faz `chown -R` de `/cache` na subida; a limpeza horária só apaga nomes gerados pelo Nexora órfãos há mais de 1 h; nada é gravado dentro de `/media` por causa de artes |
| Duas opções de interface na mesma API (sem rotas/dados paralelos) | escolha é só de apresentação e **continua persistida** (`uiVariant` por conta + padrão do servidor); desde a rodada 07 ambas renderizam **o mesmo desenho** (Beta 3) e o `data-ui` é fixo em `minimal` — o catálogo editorial e o bundle sob demanda da Beta foram removidos. A diferenciação visual pode voltar em iterações futuras |
| Erro padronizado + paginação `{items,page,limit,total,totalPages}` | contrato único (`core/errors.ts`, `core/pagination.ts`) |
| `Origin check` próprio no guard, sem `@nestjs/csrf` | superfície mínima: SPA same-origin; CORS é opt-in |
| Swagger público | decisão de pré-v1 em rede local/VPN (ver SECURITY.md) |
| Cópia atômica sem apagar origem antes do commit | queda no meio deixa apenas `.tmp`; `cleanup` recolhe |
| WebSocket ausente | polling de status de upload/jobs é suficiente na fase atual |
| Duplicidade por conteúdo (mesmo tamanho + SHA-256 na biblioteca) antes de importar | detecção exata sem falso positivo de fingerprint; hashes obsoletos são recalculados sob trava do catálogo |
| `SKIP` descarta sem importar; `REVIEW` vira conflito na Caixa de Entrada | a decisão é da conta, por envio; descarte só remove o temporário do próprio upload e depois do commit |
| Mover obra é **lógico** (troca `libraryId`, arquivos nunca saem do lugar) | evita cópia destrutiva em acervo grande; scan reconcilia disponibilidade mesmo com o arquivo em outra pasta |
| Biblioteca de sistema compartilhada (não privada) | destino comum previsível para envios sem escolha; acesso segue a permissão `media.upload` |
| Ordem de cartões de biblioteca só em `localStorage` | a API não persiste ordem; troca de navegador recomeça alfabética — decisão atual, sem rota nova |
| Seleção em massa limitada a 500 obras por chamada | mantém a transação travada do catálogo curta e previsível |
| API escuta `127.0.0.1` por padrão fora de contêiner; Compose publica só em loopback (`NEXORA_BIND_ADDRESS`) | menos superfície exposta por acidente; liberar a rede é decisão explícita |
| "Pular configuração" (modo de teste) ligado **apenas fora de produção** por padrão (`NEXORA_SETUP_SKIP`; Compose `${NEXORA_SETUP_SKIP:-false}`) | atalho para desenvolvimento/testes sem percorrer o assistente; em produção o atalho viraria porta de entrada para qualquer visitante criar admin — fica desligado até alguém assumir o risco explicitamente |

## Testabilidade

- Unitários por pacote (`vitest`): contratos compartilhados, PathGuard/walk/probe/miniaturas FFmpeg/tus/legendas/progresso, guards/DTOs da API com mocks (destino de envio, biblioteca de sistema, caminhos reservados, operações de biblioteca, rota de artes), worker (reprocess, import, scan, dedupe, geração/backfill/limpeza de artes), lógica web (setup/uploads/destinos/fila do manager/inbox/media/libraries/player/format/navegação — o skip do assistente tem `features/setup/skip.test.tsx`; o shell unificado tem `features/minimal/minimal.test.tsx`; as preferências, `pages/SettingsPage.test.tsx`) e scripts da raiz (`node --test`: versão, verificação de imagem e de privacidade do GHCR, recortes do Compose, endereço de escuta e regras do lançador local). **Resultados de execução por árvore ficam em `TASKS.md`** (rodada atual da 0.2.5: **473 passando**).
- Integração real (`scripts/integration.mjs`): sobe API+worker compilados contra PostgreSQL+Redis+FFmpeg verdadeiros, gera vídeos reais com FFmpeg e percorre setup→tus→import→scan→Inbox→**artes**→stream→progresso→permissões→limpeza (na 0.2.5 inclui JPEGs válidos via `/api/artwork/:id`, ACL/HEAD/cache, conferência do quadro sorteado, recriação após apagar o cache pelo Escanear e limpeza de órfãs). Também cobre o **"Pular configuração"** com o gate ligado explícito no script: 403 `SETUP_SKIP_DISABLED` desligado **sem criar nada**, 201 + cookie ligado, `Origin` de outro site recusado, dois cliques simultâneos (201/409 sob a mesma advisory lock), login com as credenciais devolvidas, biblioteca de sistema criada, 409 após setup normal e limpeza do banco separado ao final (**221 verificações, 0 falhas** — execução registrada na rodada anterior; não reexecutada na rodada de doc que restaurou as duas interfaces). **Apaga o banco de teste e o DB do Redis** (exige nome `*_test`/`*_b2`).
- E2E (`playwright.config.ts` + `tests/e2e/`): exige ambiente limpo com API+worker+web rodando (`E2E_BASE_URL`, `E2E_MEDIA_DIR`) **em produção, com o skip desligado** — o cenário 1 exige que o botão "Pular configuração" **não** apareça; **19 cenários em serial** no spec principal (a rodada atual fechou **19+2**: principal 19/19 e os 2 opt-in verificados) — setup pelo assistente, upload/edição/favoritos/lista, player/progresso/retomada/histórico, série+próximo episódio, Inbox (revisar, ignorar/restaurar), explorar/visão geral/jobs, scan, **a interface unificada** (cenário 9 **"Minimalista e Beta com o mesmo desenho, preferências por conta e do servidor"**: as duas opções renderizam menu lateral fixável/"Buscar no acervo"/"Olá"/"Destaques" e a preferência — por conta e padrão do servidor — persiste; conferido nas larguras 360/768/1200/1440), usuário comum/permissões, telas móveis, cartões/ordem/biblioteca de sistema/preferências de envio, **arraste nativo** (no cartão e fora dele), **pastas por arraste e pelo botão**, múltiplos envios com minimização, rejeição de incompatíveis, **duplicados por política**, **mover/editar em lote** e **excluir biblioteca com transferência** — mais **2 cenários opt-in** (`quick-setup.spec.ts`, pulados sem `E2E_QUICK_BASE_URL`, que precisa apontar para **segundo servidor limpo e isolado**, nunca o ambiente de avaliação). Contas do E2E são sorteadas a cada execução (sem credenciais fixas). O fluxo de skip é exercitado na integração e em **teste de navegador** (registro em `TASKS.md`), não no E2E de produção. Ver DEVELOPMENT.md.
