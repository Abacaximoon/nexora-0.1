# Arquitetura do Nexora

Documento do estado **real** do código (pré-v1.0; árvore `0.2.0-beta.3`, **publicada** como pré-release privada com código-fonte e imagem Docker privada — commit `395915a` na `main`, tag `v0.2.0-beta.3`, [release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3) sem assets binários, editada para referir a imagem e o run; sem deploy. CI verde em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)), com a imagem publicada **somente** no pacote privado `ghcr.io/abacaximoon/nexora-private` (`v0.2.0-beta.3`/`latest`; workflow manual `publish-ghcr-current.yml` — build, inspeção, stack de teste e publicação; run 52363117144); os pacotes `nexora` (público) e `nexora-0.1` (histórico) estão intactos; validação local registrada em `TASKS.md`). Onde algo ainda não existe, está dito como tal.

## Visão geral

Monorepo npm workspaces com três aplicações e cinco pacotes:

```
nexora/
├── apps/
│   ├── api/        NestJS 11  — HTTP, setup, auth, catálogo, uploads tus, streaming, admin
│   ├── worker/     BullMQ     — importação, varredura, reanálise, limpeza
│   └── web/        React 19   — SPA (Vite 7, Tailwind 4) com duas interfaces (MINIMAL e BETA)
├── packages/
│   ├── database/   Prisma 6 + migrações PostgreSQL
│   ├── shared/     tipos de contrato, permissões, parser de nomes, regras de senha
│   ├── config/     loadEnv validado (usado por API e worker)
│   ├── media/      PathGuard, walk, FFprobe, tus, legendas, Range, arquivos, progresso
│   └── catalog/    regras de domínio: registro, importação, disponibilidade, jobs, Inbox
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
    W -->|ffprobe / filesystem| FS[(Mídia em NEXORA_MEDIA_ROOTS)]
    API --> FS
```

A API também serve o build do frontend (`apps/web/dist`, se existir — `serveWeb` em `app.setup.ts`) e o Swagger. A fila é unidirecional: **só a API publica**; o único consumidor é o worker. **WebSocket não está implementado** — o frontend faz polling para uploads/jobs/Inbox.

## Aplicação `apps/api`

- NestJS 11 + Express 5; prefixo global `/api`; JSON body limitado a 256 kB.
- `configureApp` (`src/app.setup.ts`): helmet (sem CSP — SPA/Swagger; HSTS só com `NEXORA_PUBLIC_URL` em https), cookie-parser, CORS opcional expondo cabeçalhos tus, `trust proxy` numérico (`TRUST_PROXY`), `requestTimeout` do servidor = `NEXORA_REQUEST_TIMEOUT_SECONDS` (padrão 6 h), `keepAliveTimeout` 65 s.
- Guard global `AuthGuard` (`app.module.ts`): checagem de `Origin` em métodos não seguros (complemento ao `SameSite=Lax`), resolução da sessão pelo cookie `nexora_session`, exigência das permissões declaradas com `@RequirePermissions` (todas) / `@RequireAnyPermission` (qualquer uma); `@Public` libera.
- Filtro global (`core/exception.filter.ts`): envelope único `{error:{code,message,details?}}`; mapeia `AppError`, `MediaError`, `ImportError`, `QueueUnavailableError`, erros do Prisma; 500 nunca vaza detalhe.
- `RolesBootstrapService` garante papéis/permissões no boot, com backoff (idempotente).

Módulos (todos em `src/`): `setup`, `auth`, `storage`, `libraries` (inclui `destination.service.ts` — destino e pasta gerenciada de envio — e `system-library.ts` — biblioteca de sistema e pastas reservadas `.nexora-*`), `uploads`, `inbox`, `media`, `stream`, `playback`, `catalog` (home/search/cards), `admin` (users/roles/sessions/overview/jobs/audit-logs/settings), `core` (prisma, redis, queue, env, audit, access, pagination, validation, errors). Fora do contêiner a API escuta `127.0.0.1` por padrão (`NEXORA_HOST`; dentro de contêiner detectado, `0.0.0.0`, ficando a exposição à cargo do mapeamento de portas).

## Aplicação `apps/worker`

Processo Node único com BullMQ `Worker` (fila `nexora`, concorrência `WORKER_CONCURRENCY`, 1–8). Jobs persistentes: sem worker, uploads ficam `PROCESSING` até ele voltar. Tratadores em `src/`:

- `import-upload.ts` — FFprobe, SHA-256, identificação por nome e **destino garantido** (`identifyForImport` nunca devolve null; parser em `packages/shared/src/media-name.ts`: SxxEyy, 1x02, "Série - 07", pastas `Temporada 03`, ano entre parênteses, numeração absoluta de anime → T1E125). `mode=auto` + biblioteca acessível → `importIntoLibrary` (**sem limiar de confiança**; `autoOrganize` só decide a política de nomes — `Título (Ano)/... `; séries sempre por temporada), publicação com `placeFile` (**hardlink quando no mesmo volume** — atômico e sem cópia; senão cópia para `.tmp` + rename sob trava de nome; exFAT/SMB sem hardlink usam rename), remove a origem só após commit no banco. Antes de importar, o catálogo da biblioteca é travado e varrido por duplicidade de **conteúdo** (mesmo tamanho + SHA-256): com política `SKIP` o envio é descartado como "já existe" (só o temporário do próprio upload sai, após confirmar no banco); com `REVIEW` (padrão) vira item da Inbox com conflito `DUPLICATE` marcado. Sem destino, acesso perdido durante o processamento, `mode=inbox` ou identificação insegura para a Inbox: item `NEEDS_REVIEW`/`MATCHED` na Caixa de Entrada (`confidence ≥ 0.8` decide só o selo), arquivo fica em `.incoming`.
- `scan-library.ts` — walk das pastas (`walkVideoFiles`, ignora ocultos/`.tmp`/`.part`/lixeiras de SO e as pastas reservadas `.nexora-*`, symlink só se o destino fica no limite, pula arquivos modificados há <5 s), indexa, atualiza técnico, reconhece faixas de áudio sidecar (só contadas; o player ainda não as reproduz), aponta duplicata de conteúdo que aponte para a mesma obra/episódio como conflito na Inbox, manda para a Inbox o que não identifica, preserva decisões manuais, reconcilia disponibilidade inclusive de obras **movidas** para outras bibliotecas cujos arquivos seguem na pasta (`reconcileFiles` por local), nunca move nem apaga arquivos.
- `maintenance.ts` — `reprocess-inbox` (novo probe preservando edições do usuário via `userEdits`; um conflito `DUPLICATE` continua aguardando a decisão em vez de ser limpo) e `cleanup` (expira uploads parciais, reempurra jobs órfãos após queda do Redis, expurga jobs encerrados após `NEXORA_JOB_RETENTION_DAYS`, remove `.tmp` próprios com mais de 24 h; nada em `.incoming`/`.trash` é apagado automaticamente).
- Scheduler `cleanup` a cada 1 h (`upsertJobScheduler`) + execução no boot.

## Aplicação `apps/web`

React 19 + Vite 7 + Tailwind 4 + Radix UI + TanStack Query 5 + React Router 7 + framer-motion; `tus-js-client` para upload; `hls.js` importado sob demanda (pronto para um futuro HLS — o backend hoje só devolve `DIRECT_PLAY`).

- **Duas interfaces completas** sobre a mesma API/rotas/dados (0.2.0-beta.1): **Minimalista** (visual original, pequenos ajustes) e **Beta** (nova; cinematográfica, animada, shell recolhível, home dinâmica com hero/carrosséis/"continuar assistindo"). A troca é pelo atributo `data-ui` no `<html>` + tokens/classes `ui-*` (`src/styles/index.css` e `beta.css`); os componentes da Beta são carregados com `lazy()` — a Minimalista **não baixa** o JS da Beta. A escolha é por usuário (Configurações → `PATCH /api/auth/preferences`) com override explícito (`uiVariantOverride`) sobre o padrão do servidor (Administração → Aparência, `settings.manage`, `GET/PATCH /api/admin/settings/ui`). Respeita a preferência persistida `reduceMotion` do usuário e `prefers-reduced-motion`.
- `src/app/router.tsx`: gates (`SetupGate`, `GuestGate`, `AuthGate`, `RequirePermission`) espelham as permissões da API apenas para UX — a autoridade é o backend.
- `src/features/setup`: assistente **rápido (4 etapas)** ou **avançado (11 etapas)**, progresso, validação em tempo real, ajuda, restauração de valores recomendados e resumo editável. O rascunho em `localStorage` não inclui a senha (`serializeDraft`).
- `ui` (VariantPicker) e `beta` (BetaHome, BetaShell, FirstRun com arrastar-e-soltar, guia e pendências).
- `uploads`: UploadManager fora do React e **painel flutuante minimizável**. A navegação continua durante os envios. Blocos de 64 MiB; limite de 1–4 envios simultâneos (padrão 2), salvo no navegador e compartilhado pelas contas da mesma origem. Permite pausar, continuar, cancelar e reprocessar. Consulta em lote, até 200 envios salvos localmente por usuário e listagem de até 500 no servidor.
- `destinations.ts` aplica a prioridade cartão → rota → padrão → sistema. `useFileDrop` percorre pastas soltas por arraste e avisa sobre arquivos vazios ou incompatíveis. O diálogo "Envio manual" começa no modo de revisão da Caixa de Entrada; `inbox` destaca conflitos de duplicidade.
- `libraries`: ordem local por arraste ou setas, por navegador e usuário. O cartão da biblioteca de sistema sinaliza a proteção. A exclusão de biblioteca com obras exige transferência prévia.
- `media`: cartões, fileiras, detalhe, edição e seleção na página atual. A API aceita até 500 obras por operação. A interface oferece "Mover", "Editar em lote" e arraste entre bibliotecas.
- `player` (atalhos, legenda, velocidade, PiP, próximo episódio via `nextEpisode`, novas tentativas e gravação serializada de progresso), `admin` e `auth`. As preferências de conta incluem biblioteca padrão, ocultar "Não classificados" quando vazia e política de duplicados (`PATCH /api/auth/preferences`; `defaultLibraryId=null` = usar a de sistema).
- Design system em `src/components/ui` (importação direta; sem barrel) + tokens em `src/styles/index.css` (tema escuro, paleta de acento `#397BFF`/`#895CFF`/`#5F6CFF`/`#32D296` aplicada em runtime, padrão `#397BFF`).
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
- **Reservados para fases futuras (sem rotas/UI)**: `Collection`, `Person/Credit`, `Genre/Tag/Category` (gêneros já são usados via texto nos itens; tabelas auxiliares), `TranscodeSession`, `WatchRoom`, `Notification`, `Backup`, `ExternalMetadata`, `Artwork` (o modelo existe; a geração/provedores não).
- Busca: `MediaItem.searchText` com índice GIN `pg_trgm` (extensão criada na migração init).

## Fluxos principais

### Setup atômico

`GET /api/setup/status` (público; só expõe raízes de mídia **antes** de completar) → `POST /api/setup` (público, RateLimiter 20/10 min por IP). Dentro de uma única transação ($transaction, timeout 30 s): `pg_advisory_xact_lock('nexora.setup')` serializa concorrentes → dupla checagem do flag `setup.completed` → seed de papéis → cria admin, settings, StorageLocations, Libraries/Folders com `LibraryAccess` → **depois das bibliotecas escolhidas** garante a de sistema (`ensureSystemLibrary`, sob advisory lock próprio; usa um local gravável recém-cadastrado ou raiz permitida, sem seguir links) → sessão + auditoria → **só então** cria pastas no disco (com registro para desfazer; `removeCreated` usa `rmdir` de pastas vazias). Primeira pessoa autenticada = administradora. Em instalação já configurada (upgrade), nada é criado antes do setup: a biblioteca de sistema aparece no boot do verificador de papéis ou na primeira necessidade de destino (`DestinationService.systemLibraryId`), idempotente, sem tocar nas bibliotecas e mídias existentes.

### Autenticação e sessão

Login argon2id (64 MiB/3 iterações, semáforo `ARGON2_CONCURRENCY`) → token opaco de 32 bytes (base64url); o banco guarda `SHA-256(token)` (`Session.tokenHash` único). Cookie `nexora_session`: `HttpOnly`, `SameSite=Lax`, `Secure` quando `COOKIE_SECURE=true` ou `NEXORA_PUBLIC_URL` em https, TTL `SESSION_TTL_DAYS` (30). Bloqueio progressivo por conta: 5 falhas→1 min, 8→5 min, 11+→15 min; contador zera no sucesso ou reset de senha pelo admin; limiter extra 20 tentativas/15 min por IP. Respostas timing-uniformes com dummy hash. Dispositivos nomeados reutilizados por usuário.

### Upload tus (retomável) com reserva de espaço

`POST /api/uploads` valida `Tus-Resumable`, `Upload-Length` (≤ `NEXORA_MAX_UPLOAD_BYTES`), `Upload-Metadata` (parser estrito em `packages/media/src/tus.ts`), nome de arquivo sem caminho, extensão de vídeo suportada, modo `auto|inbox`, `duplicatePolicy` (`REVIEW|SKIP`; ausente, vale a preferência da conta) e biblioteca visível — **destino explícito sem acesso é recusado (nunca trocado)**; sem destino, o servidor resolve biblioteca padrão → de sistema e cai para `inbox` — e exige que **o arquivo inteiro** caiba no espaço livre menos a reserva (`statfs`; `NEXORA_UPLOAD_RESERVE_BYTES`, padrão 512 MiB; 507 quando não; `DestinationService.prepare` também recusa 507 quando a pasta do destino não comporta o arquivo e cria a pasta gerenciada que faltar). Um envio retomado só continua enquanto o dono puder ver o destino. Grava `.partial/<uuid>.part`, linha `UploadSession` com expiração. `PATCH` exige `Content-Length` (chunked → 411), offset igual ao atual (409 com o offset real no header), nunca excede o total (413); grava em `r+` com sync; conexão caída mantém os bytes. Trava em memória por upload (segunda escrita simultânea → 423; **por isso, instância única da API**). Ao completar: rename para `.incoming/<uuid>.bin`, verificação de tamanho, status `PROCESSING`, job `IMPORT` na fila (falha do Redis marca FAILED recuperável por "reprocessar"). `HEAD` devolve offset real do arquivo (reconcilia com o banco); `DELETE` termina (terminations); cliente usa blocos de 64 MiB.

### Importação automática × Caixa de Entrada

**Destino de um envio (sem modal), em ordem de prioridade:** o **cartão** onde o arquivo foi solto → a **biblioteca aberta** na rota → a **biblioteca padrão** da conta (`defaultLibraryId`) → a biblioteca de sistema **Não classificados**; sem nenhuma, o arquivo vai para a Caixa de Entrada. O destino apontado pelo usuário nunca é substituído em silêncio: biblioteca inexistente/sem acesso aborta o envio (o servidor decide na criação quando a lista do navegador ainda não chegou). A cadeia espelhada vale no backend: sem `libraryId`, `POST /api/uploads` usa a padrão (se ainda autorizada) ou a de sistema; um destino garantido ganha pasta gerenciada `.nexora-libraries/<id>` sob demanda e, se ela não comportar o arquivo, o envio é recusado **antes** de começar (507); destino offline não impede o envio — o worker mantém o item na Inbox até reprocessamento. `mode=auto` não exige `autoOrganize` nem confiança mínima (ver `apps/worker`): o destino decide e `identifyForImport` sempre produz uma obra (nome limpo ou "Vídeo sem título", nunca agrupada por acaso; filme sem ano só vira nova versão com duração equivalente). Na Caixa de Entrada, `confidence ≥ 0.8` distingue `MATCHED` de `NEEDS_REVIEW`; duplicidade de conteúdo vira conflito `DUPLICATE` (`REVIEW`) ou descarte (`SKIP`). O **Envio manual** (dialog "Envio manual") é o caminho de revisão: manda para a Inbox, e organizar automaticamente é escolha explícita.

Varredura de biblioteca (SCAN) percorre as pastas **sem mover nada**: indexa o que identifica, coloca o resto na Inbox (conteúdo idêntico apontando para a mesma obra/episódio vira conflito), preserva decisões manuais do usuário (itens ignorados só voltam se o arquivo mudou; sugestões editadas não são sobrescritas) e reconcilia disponibilidade — inclusive a de obras movidas cujos arquivos estão em pastas de outras bibliotecas.

### Movimentação lógica e operação em massa

`POST /api/libraries/move` (biblioteca destino visível + `library.manage`) move **até 500** obras de uma vez mudando apenas a vinculação da obra à biblioteca: ids, versões, arquivos, legendas e histórico permanecem; nada é copiado, movido no disco ou apagado. As bibliotecas envolvidas são travadas por advisory lock e as obras relidas sob trava (mudança concorrente → 409). `PATCH /api/libraries/batch` (`media.edit_metadata`, mesma seleção ≤ 500) aplica ano, classificação e sinopse em massa. `DELETE /api/libraries/:id?transferTo=` exige biblioteca vazia **ou** transfere antes as obras e os pendentes da Inbox para o destino escolhido; a biblioteca de sistema não pode ser excluída. Na interface: seleção múltipla com menu "Mover"/"Editar em lote", arraste de obras sobre cartões e ordem dos cartões de biblioteca guardada em `localStorage` (por navegador e usuário — a API não persiste ordem).

### Streaming Direct Play

`GET /api/stream/files/:fileId` (permissão `playback.watch`; visibilidade por `LibraryAccess`): o caminho **vem do banco** e é revalidado a cada requisição com `PathGuard.resolveInside` contra o `StorageLocation` (traversal no banco → 404 sem vazar caminho). `sendFile` implementa Range manual (`parseRange`: 206 com Content-Range, 416 `bytes */size`, HEAD sem corpo, stream em pipeline que fecha na desconexão). Legendas: `GET /api/stream/files/:fileId/subtitles/:trackId.vtt` — apenas faixas **externas** em SRT/VTT (≤10 MiB, mesma pasta do vídeo), decodificadas (UTF-8/UTF-16LE/Windows-1252) e convertidas SRT→VTT em memória. Na prática: MKV/HEVC dependem do decodificador do navegador — sem transcodificação, podem não tocar.

### Progresso e histórico

`PUT /api/progress` valida posição/duração contra a duração do servidor (`computeProgress`; tolerância 5 s, duração ≤ 10 dias), marca concluído em ≥95%, e mantém `PlaybackHistory` com sessões (gap de 30 min; conclusão encerra a sessão; re-salvar logo após concluir não duplica). O player grava a cada 5 s e na saída, com gravações **serializadas** (sem corrida de offset). `GET /api/{media,episodes}/:id/playback` devolve `resume` para continuar e, em episódios, `nextEpisode` (id, título, temporada, número, duração e progresso do episódio seguinte disponível — `findNextEpisode` foi removido do frontend e a seleção vive no backend, `playable.service.ts`; especiais não emendam com temporadas regulares).

### Disponibilidade de disco

`StorageLocation.status` reflete leitura/escrita atuais; `verifyFilesystem` compara o `filesystemId` do device: mudou e **nenhum** arquivo conhecido está presente (NAS/disco desmontado) → local `UNAVAILABLE`, nada é marcado ausente, nada é gravado; algum arquivo presente → adota o novo id. `reconcileFiles` só alterna `AVAILABLE`/`UNAVAILABLE` — **nunca apaga registros**. Erros que não são ENOENT (ex.: permissão) não contam como "sumido".

### Jobs e fila

`enqueueJob` (`packages/catalog/src/jobs.ts`) cria o `ProcessingJob` com `dedupeKey` (type:targetId) única — corrida de scan devolve o job ativo (200 vs 202) — e publica no BullMQ (3 tentativas, backoff exponencial 3 s; `jobId` = id do banco, que é a fonte da verdade do status). Redis indisponível → 503 `QUEUE_UNAVAILABLE`; o `cleanup` reempurra jobs perdidos e retoma uploads órfãos.

### Frontend e design system

Tema escuro com tokens Tailwind 4 (`--color-bg/surface/line/...`), fontes Inter/Manrope variáveis, acento do usuário aplicado em runtime (`--accent`, paleta `ACCENT_COLORS`, padrão `#397BFF`). Desde a 0.2.0-beta.1 existem **dois conjuntos de tokens/classes** (`ui-*`) ativados por `data-ui='minimal'|'beta'` no `<html>` — a estrutura de dados e as rotas são as mesmas. Componentes base próprios sobre Radix (button, dialog, dropdown, select, tabs, toast, tooltip, states com skeleton/erro/vazio). Layout: `AppShell` (sidebar desktop + navegação inferior mobile) na Minimalista; shell recolhível com rail, home dinâmica (hero, carrosséis, continuar assistindo) e experiência de primeiro acesso na Beta; player imersivo fora do shell; uploads vivem acima das rotas (`UploadProvider`) para continuarem durante a navegação.

## Decisões e limitações registradas

| Decisão/limitação | Motivo |
|---|---|
| API em instância única | travas de upload e Inbox em memória; locks de setup/admin usam advisory lock do PG (cross-process) mas as demais não |
| Sem transcodificação/remux/HLS (por ora) | v0.5 do roadmap; player já suporta a fonte HLS quando existir |
| Hardlink + rename para publicar cross-volume | atômico e barato quando no mesmo fs; em exFAT/SMB a publicação é por renomeação sob trava `.nexora-lock.tmp` |
| `.incoming`/`.trash` nunca apagados automaticamente | recuperação manual; `.trash` exige limpeza humana |
| SRT→VTT em memória ≤ 10 MiB | legendas reais raramente passam disso; evita streaming do parse |
| PostgreSQL/Redis internos no Compose | autocontenção do host; rede `backend` é `internal: true`, nada esposto |
| Um único `compose.yaml` com build local (via oficial da tag, fonte da verdade) | antes eram 4 arquivos de compose + `Dockerfile.download`; simplifica Dockge e dispensa registro na instalação padrão; worker reutiliza a mesma imagem. Desde a beta.3 há caminho alternativo documentado com a imagem pronta do **pacote privado** `ghcr.io/abacaximoon/nexora-private` (Compose sem `build:`, atualização via Update; ver docs/DOCKER.md) |
| `NEXORA_DATA_PATH` único para media/uploads/cache/transcode/backups | um ponto de montagem para o usuário; subpastas criadas automaticamente; só `config`, `postgres-data` e `redis-data` seguem volumes nomeados |
| Duas interfaces na mesma API (sem rotas/dados paralelos) | escolha é só de apresentação; `data-ui` + lazy loading evita baixar o bundle da Beta quem não a usa |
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

## Testabilidade

- Unitários por pacote (`vitest`): contratos compartilhados, PathGuard/walk/probe/tus/legendas/progresso, guards/DTOs da API com mocks (destino de envio, biblioteca de sistema, caminhos reservados, operações de biblioteca), worker (reprocess, import, scan, dedupe), lógica web (setup/uploads/destinos/fila do manager/inbox/media/libraries/player/format) e scripts da raiz (`node --test`: versão, verificação de imagem e de privacidade do GHCR, recortes do Compose, endereço de escuta e regras do lançador local). **Resultados de execução por árvore ficam em `TASKS.md`.**
- Integração real (`scripts/integration.mjs`): sobe API+worker compilados contra PostgreSQL+Redis+FFmpeg verdadeiros, gera vídeos reais com FFmpeg e percorre setup→tus→import→scan→Inbox→stream→progresso→permissões→limpeza. **Apaga o banco de teste e o DB do Redis** (exige nome `*_test`/`*_b2`).
- E2E (`playwright.config.ts` + `tests/e2e/`): exige ambiente limpo com API+worker+web rodando (`E2E_BASE_URL`, `E2E_MEDIA_DIR`); **19 cenários em serial** no spec principal — setup pelo assistente, upload/edição/favoritos/lista, player/progresso/retomada/histórico, série+próximo episódio, Inbox (revisar, ignorar/restaurar), explorar/visão geral/jobs, scan, **as duas interfaces**, usuário comum/permissões, telas móveis, cartões/ordem/biblioteca de sistema/preferências de envio, **arraste nativo** (no cartão e fora dele), **pastas por arraste e pelo botão**, múltiplos envios com minimização, rejeição de incompatíveis, **duplicados por política**, **mover/editar em lote** e **excluir biblioteca com transferência** — mais **2 cenários opt-in** (`quick-setup.spec.ts`, pulados sem `E2E_QUICK_BASE_URL`, que precisa apontar para **segundo servidor limpo e isolado**, nunca o ambiente de avaliação). Contas do E2E são sorteadas a cada execução (sem credenciais fixas). Ver DEVELOPMENT.md.
