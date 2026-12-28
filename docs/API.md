# API do Nexora

Referência resumida dos endpoints **reais** implementados em `apps/api/src/**`. A especificação viva é o Swagger: `GET /api/docs` (UI) e `GET /api/openapi.json` (JSON), gerados do próprio código (NestJS 11 + `@nestjs/swagger`, versão `0.2.0-beta.1`). Este documento foi conferido contra os controllers; em divergência, o código/Swagger vencem.

## Convenções

- **Prefixo**: tudo sob `/api`. Em dev: `http://localhost:8585/api`; no Docker, porta 8585 (única publicada).
- **Autenticação**: cookie de sessão `nexora_session` (HttpOnly, SameSite=Lax, Secure condicional). Login/logout/setup abaixo. Não há tokens de API nesta fase.
- **Origem**: requisições não seguras (POST/PATCH/PUT/DELETE) com header `Origin` precisam bater com o `Host`, `NEXORA_PUBLIC_URL` ou `CORS_ORIGINS` — caso contrário `403 ORIGIN_NOT_ALLOWED`.
- **Erros** (filtro global): envelope único

  ```json
  { "error": { "code": "CODIGO_ESTAVEL", "message": "mensagem legível pt-BR", "details": { } } }
  ```

  `details` aparece apenas quando há contexto seguro (ex.: validação). Códigos comuns: `VALIDATION_ERROR` (400, via pipe), `BAD_REQUEST`, `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `PAYLOAD_TOO_LARGE`/`UPLOAD_TOO_LARGE` (413), `LENGTH_REQUIRED` (411), `UNSUPPORTED_TUS_VERSION` (412), `UNSUPPORTED_MEDIA_TYPE` (415), `UPLOAD_LOCKED` (423), `TOO_MANY_ATTEMPTS` (429), `INSUFFICIENT_STORAGE` (507), `QUEUE_UNAVAILABLE`/`DATABASE_UNAVAILABLE`/`FFMPEG_UNAVAILABLE` (503), `INTERNAL_ERROR` (500). Recursos que o usuário não pode ver respondem **404** (nunca 403), para não revelar existência.
- **Paginação**: `?page=` (≥1, máx. 100 000) e `?limit=` (1–100; padrões por rota). Resposta em página: `{ items, page, limit, total, totalPages }`.
- **Body JSON**: limite 256 kB por requisição.
- **Permissões**: códigos de `packages/shared/src/permissions.ts`; a coluna abaixo lista o exigido pelo `@RequirePermissions`/`@RequireAnyPermission` do handler (guard global). Papéis padrão estão no README/SECURITY.

## System / setup / auth

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| GET | `/api/health` | pública | `{status: ok\|degraded\|error, version, versionName, uptimeSeconds, checks:{database,redis}}`; 503 só sem banco; sem Redis = `degraded` |
| GET | `/api/setup/status` | pública | `{needsSetup, serverName, language, version, versionName, defaultUiVariant, hardware}` + `availableRoots` **apenas antes** de concluir o setup |
| POST | `/api/setup` | pública (rate limit 20/10 min por IP) | Cria admin + locais + bibliotecas atomicamente. Obrigatórios só `language`, `serverName` e `admin{name,email,password}` (modo rápido); opcionais `storageLocations`, `libraries`, `transcode`, `appearance`, `uiVariant` (`MINIMAL\|BETA`, vira o padrão do servidor); 201 com `{user}` + cookie de sessão; 409 `SETUP_ALREADY_COMPLETED`; 400 `WEAK_PASSWORD`/`DUPLICATE_STORAGE`/`STORAGE_NOT_FOUND`/`LIBRARY_FOLDER_OVERLAP` |
| POST | `/api/auth/login` | pública | `{email, password, deviceName?}` → 200 `{user}` + cookie; erros 401 genéricos; 429 por IP; lockout progressivo por conta |
| POST | `/api/auth/logout` | sessão | 204; revoga a sessão atual |
| GET | `/api/auth/me` | sessão | `{user}` (id, nome, e-mail, papel, permissões, preferências) |
| PATCH | `/api/auth/preferences` | sessão | `{uiVariant?, accentColor?, reduceMotion?, defaultLibraryId?, hideEmptySystemLibrary?, duplicatePolicy?}` (ao menos um) altera só a própria preferência; omitido mantém, `null` volta ao padrão (`hideEmptySystemLibrary` e `duplicatePolicy` não aceitam `null`) → 200 `{user}`; 400 `VALIDATION_ERROR`; 404 se `defaultLibraryId` não for visível |

### Interface (`MINIMAL` / `BETA`)

`user.preferences.uiVariant` é a interface a exibir (escolha do usuário ou, sem ela, o padrão do servidor);
`user.preferences.uiVariantOverride` é a escolha explícita (`null` = herda). Sem padrão definido, vale `MINIMAL`.

### Demais preferências

`user.preferences` traz os valores efetivos: `language`, `theme`, `coverSize`, `accentColor` e `reduceMotion`.
No PATCH, `uiVariant` aceita `MINIMAL\|BETA`; `accentColor` aceita `#397BFF` (padrão), `#895CFF`, `#5F6CFF` ou
`#32D296` (sem diferenciar maiúsculas; constantes `ACCENT_COLORS` em `packages/shared`); `reduceMotion` é booleano
(padrão `false`). O valor `#7c5cff`, default antigo do banco, continua gravado e é devolvido como `#397BFF`.

### Preferências de envio

- `defaultLibraryId: string|null` — destino de envios sem biblioteca. `null` = **Não classificados** (enviar o id dela grava `null`). Excluir a biblioteca volta o valor a `null`. Se o acesso for retirado depois, o valor continua gravado, mas o envio usa **Não classificados**.
- `hideEmptySystemLibrary: boolean` (padrão `false`) — só preferência de interface; a API continua listando a biblioteca.
- `duplicatePolicy: "REVIEW"|"SKIP"` (padrão `REVIEW`) — `REVIEW` manda o conteúdo repetido à caixa de entrada; `SKIP` descarta o envio e marca `duplicate: true`.

## Storage (`storage.manage`)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/storage/available` | Raízes de mídia permitidas (`NEXORA_MEDIA_ROOTS`) com espaço/leitura/escrita e subdiretórios |
| GET | `/api/storage/locations` | Locais cadastrados: status, uso total/livre, uso por biblioteca |
| POST | `/api/storage/locations` | `{name, path}` → valida dentro das raízes; 409 `STORAGE_EXISTS`; 409 `STORAGE_PATH_RESERVED` se o caminho informado ou o real (link/junction) passar por uma pasta `.nexora-*` abaixo de uma raiz (vale também no setup; locais já cadastrados não mudam) |
| POST | `/api/storage/locations/:id/check` | Revalida o status no disco (inclusive montagem ausente) |

## Libraries (`library.view`; escrita também exige `library.manage`)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/libraries` | Bibliotecas visíveis ao papel (`LibraryAccess`; Administrator vê todas) |
| GET | `/api/libraries/:id` | Detalhe (pastas, contagens, `roleIds`) |
| GET | `/api/libraries/:id/items` | Página de cards; query: `page, limit, q, sort (recent|title|-title|year|-year|createdAt|-createdAt), type, genre, year, watched` |
| POST | `/api/libraries` | `{name, type, folders:[{storageLocationId, path?}], roleIds, layout, coverAspect, autoOrganize, watchEnabled, ...}`; pastas sobrepostas → 409 `LIBRARY_FOLDER_OVERLAP` (nada é criado no disco em caso de rejeição) |
| PATCH | `/api/libraries/:id` | Edição parcial (mesmo DTO, incl. troca de pastas/acessos) |
| DELETE | `/api/libraries/:id?transferTo=UUID` | 204; nunca apaga arquivos. Sem `transferTo`, biblioteca com obras → 409 `LIBRARY_NOT_EMPTY`; com ele, obras e itens da caixa de entrada passam ao destino na mesma transação. 400 `INVALID_TRANSFER_TARGET`, 404 destino invisível, 409 `LIBRARY_TYPE_MISMATCH`/`LIBRARY_PROTECTED` |
| POST | `/api/libraries/move` | `{mediaItemIds: UUID[1..500], libraryId}` → 200 `{libraryId, moved}`. Muda só a biblioteca: ids, versões, arquivos, legendas, progresso e favoritos permanecem. Exige acesso à origem e ao destino (404). 409 `LIBRARY_TYPE_MISMATCH`/`CONCURRENT_UPDATE` |
| PATCH | `/api/libraries/batch` | (`media.edit_metadata`, sem exigir `library.manage`) `{mediaItemIds, year?, contentRating?, overview?}` → 200 `{updated}`; omitido mantém, `null` limpa; campos alterados entram em `lockedFields`. Tudo ou nada (404) |
| POST | `/api/libraries/:id/scan` | (`library.manage`) Enfileira SCAN; 202 se criado, 200 se já havia job ativo do mesmo alvo (dedupe) |

### Não classificados (biblioteca de sistema)

- `LibraryDto.isSystem: boolean`. Existe no máximo uma (índice único parcial). É criada na transação do setup ou, em instalação já configurada, na subida da API; **nunca antes do setup**.
- Arquivos ficam em `.nexora-unclassified` num local gravável. Sem nenhum local cadastrado, a API cadastra uma raiz de `NEXORA_MEDIA_ROOTS` como local `Nexora`. Sem local gravável, a biblioteca é criada sem pasta e a pasta é criada no próximo envio ou reinício.
- Acesso inicial: Administrator e papéis com `media.upload` (convidado e infantil não). Criar papel com `media.upload`, ou conceder/retirar essa permissão, ajusta o acesso; o administrador pode ajustar `roleIds`. É **compartilhada**: quem tem acesso vê os envios dos outros.
- `DELETE`, mudança de nome, tipo ou pastas → 409 `LIBRARY_PROTECTED`. Demais campos, `roleIds` e scan funcionam.
- Pastas iniciadas por `.nexora-` são reservadas: usá-las em outra biblioteca, mesmo por um alias, → 409 `LIBRARY_FOLDER_RESERVED`; cadastrá-las como local → 409 `STORAGE_PATH_RESERVED`. Uma biblioteca sem pastas que recebe um envio ganha `.nexora-libraries/<id>`.
- Obras movidas (ou transferidas) **mantêm os arquivos na pasta original**. O scan do destino não procura arquivos novos nessas pastas, mas o worker confere a disponibilidade dos que já pertencem a obras da biblioteca.

## Uploads tus (`media.upload`)

Protocolo tus 1.0.0; extensões `creation,termination`; versão errada do header `Tus-Resumable` → 412. Cabeçalhos expostos no CORS quando ativo: `Location, Upload-Offset, Upload-Length, Tus-Resumable, Content-Range`.

| Método | Rota | Descrição |
|---|---|---|
| OPTIONS | `/api/uploads` e `/api/uploads/:id` | pública; discovery (`Tus-Version`, `Tus-Extension`, `Tus-Max-Size`) |
| POST | `/api/uploads` | Cria sessão. Headers: `Upload-Length` (> 0, ≤ máx.) e `Upload-Metadata` base64 com `filename` (sem caminhos; extensões: mp4, mkv, avi, mov, webm, mpeg, mpg, m4v, ts, m2ts), `filetype?`, `libraryId?` (deve ser visível; sem acesso → 404, nunca é trocado), `mode?` (`auto|inbox`), `duplicatePolicy?` (`REVIEW|SKIP`; padrão: preferência do usuário), `relativePath?`, `fingerprint?`. Sem `libraryId` e sem `mode=inbox`: biblioteca padrão do usuário (se autorizada) ou **Não classificados**, em `auto`; sem nenhum destino autorizado vai à caixa de entrada (`mode=auto` explícito → 400 `LIBRARY_REQUIRED`). `mode=inbox` preserva a caixa de entrada. Valida reserva de espaço e o espaço do destino (507); destino offline não recusa o envio. 201 + `Location: /api/uploads/:id`, `Upload-Offset: 0` |
| HEAD | `/api/uploads/:id` | `Upload-Offset`/`Upload-Length` atuais (offset = arquivo real; `Cache-Control: no-store`); 404 se expirado/cancelado |
| PATCH | `/api/uploads/:id` | Continua o envio. Exige `Content-Type: application/offset+octet-stream`, `Content-Length` > 0 (chunked → 411) e `Upload-Offset` igual ao atual (409 `UPLOAD_OFFSET_MISMATCH`, header com offset real); exceder total → 413; escrita concorrente → 423; 204 + novo offset. Ao completar: rename p/ `.incoming`, status `PROCESSING`, job `IMPORT` |
| GET | `/api/uploads` | Página das próprias sessões (ou todas, com `admin.overview`); `?status=PENDING\|UPLOADING\|PROCESSING\|COMPLETED\|FAILED\|CANCELLED` |
| GET | `/api/uploads/:id` | DTO (`owned`, progresso, `mode`, `duplicate`, `processing:{inboxFileId,inboxStatus,mediaItemId,error}`, sem caminhos do servidor). `HEAD`, `PATCH` e `reprocess` do dono exigem acesso atual à biblioteca (404) |
| DELETE | `/api/uploads/:id` | Termina/cancela (dono; 204; 409 se já recebido) |
| POST | `/api/uploads/:id/reprocess` | (`media.upload`, dono) Reenvia o job `IMPORT` de um FAILED/PROCESSING; 202 |

Erros: `INVALID_UPLOAD_LENGTH`, `INVALID_METADATA`, `INVALID_FILE_NAME`, `UNSUPPORTED_MEDIA_TYPE` (415), `LIBRARY_REQUIRED`, `UPLOAD_TOO_LARGE`, `INSUFFICIENT_STORAGE` (507), `UPLOAD_LOCKED` (423), `LENGTH_REQUIRED` (411), `INVALID_CONTENT_TYPE`, `UPLOAD_OFFSET_MISMATCH`, `UPLOAD_EXCEEDS_LENGTH`, `UPLOAD_NOT_CANCELLABLE`, `UPLOAD_NOT_REPROCESSABLE`.

## Inbox (`library.view` + regras de dono/papel por item)

Visibilidade: Administrator vê tudo; donos veem seus uploads; editores (`media.edit_metadata`) veem também itens vindos do **armazenamento** das bibliotecas acessíveis. Flags no DTO: `canEdit`, `canDecide` (inclui acesso à biblioteca), `canRestore`.

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/inbox` | Página; `?status=NEW\|MATCHED\|NEEDS_REVIEW\|IMPORTED\|IGNORED&libraryId=`; **sem `status` mostra apenas abertos** (não IMPORTED/IGNORED) |
| GET | `/api/inbox/:id` | Detalhe com `suggestion`, `probeAvailable`, `previewAvailable`, `source: UPLOAD\|STORAGE` |
| GET | `/api/inbox/:id/stream` | Pré-visualização do arquivo pendente (suporta HTTP Range; 409 se item fechado/arquivo ausente) |
| PATCH | `/api/inbox/:id` | `{suggestion:{type?,title?,originalTitle?,year?,overview?,seasonNumber?,episodeNumber?,absoluteNumber?,libraryId?}}` → `NEEDS_REVIEW`, edições preservadas em reprocessos |
| POST | `/api/inbox/:id/reprocess` | Enfileira `PROBE`; 202 `{jobId}` |
| POST | `/api/inbox/:id/commit` | Importa: exige `libraryId` + `title`; `type MOVIE|SERIES` (compatível com a biblioteca; série exige temporada/episódio — 400 `EPISODE_REQUIRED`/`INVALID_TYPE`); opções `organize`, `keepOriginalName`, `versionLabel`, `year`, `overview`... Idempotente (repetir devolve a mesma obra). Resposta 200 `{mediaItemId, episodeId, inboxFile}` |
| POST | `/api/inbox/:id/ignore` | 204; lixeira lógica (upload físico move para `.trash`; **nunca apagado automaticamente**); 409 `INBOX_CLOSED` se importado |
| POST | `/api/inbox/:id/restore` | Reabre ignorado (devolve upload para `.incoming`); 409 `INBOX_NOT_IGNORED` se aberto |

## Media & catálogo (`library.view`, salvo indicação)

| Método | Rota | Auth extra | Descrição |
|---|---|---|---|
| GET | `/api/media/:id` | — | Detalhe completo (obra, temporadas/episódios, versões com arquivos/faixas/`convertible`, progresso, `lockedFields`, artes nulas hoje) |
| PATCH | `/api/media/:id` | `media.edit_metadata` | Edita título/ano/sinopse/classificação/duração/gêneros/`lockedFields` (campos travados resistem a re-scan) |
| GET | `/api/media/:id/playback` | `playback.watch` | `{method: "DIRECT_PLAY", fileId, streamUrl, mimeType, durationSeconds, audioTracks, subtitleTracks:[{url VTT ou null}], chapters, resume}`; 409 `MEDIA_UNAVAILABLE`; séries → 400 `SERIES_NOT_PLAYABLE` (assista por episódio) |
| PUT/DELETE | `/api/media/:id/favorite` | — | 204; idempotente |
| PUT/DELETE | `/api/media/:id/watchlist` | — | 204; idempotente |
| GET | `/api/episodes/:id` | — | Detalhe de episódio |
| PATCH | `/api/episodes/:id` | `media.edit_metadata` | Corrige título/números (conflito → 409 `EPISODE_CONFLICT`); rescan preserva a correção |
| GET | `/api/episodes/:id/playback` | `playback.watch` | Igual ao de mídia, com `nextEpisode` preenchido (ver abaixo) |
| GET | `/api/home` | — | Fileiras `{sections:[{id,title,layout,items}]}` — só seções não vazias (continuar assistindo, recentes, favoritos, não assistidos) |
| GET | `/api/search` | — | `?q=&page=&limit=&libraryId=&type=&genre=&year=&watched=&sort=` (busca trigram sem acento) |

### `nextEpisode`

As duas rotas de playback devolvem `nextEpisode`; em filmes/vídeos é sempre `null`. Em episódios é o primeiro
episódio com arquivo disponível depois do atual, na ordem temporada/número (especiais, temporada 0, só continuam em
especiais), ou `null` se não houver. Tipo `NextEpisodeSummary`:

`{id, title: string|null, seasonNumber, number, durationSeconds: number|null, runtimeMinutes: number|null,
progress: {positionSeconds, durationSeconds, percentage, completed}|null}`

## Stream (`playback.watch`)

| Método | Rota | Descrição |
|---|---|---|
| GET/HEAD | `/api/stream/files/:fileId` | Arquivo com HTTP Range: 200 (Accept-Ranges) / 206 + `Content-Range` / 416 `RANGE_NOT_SATISFIABLE`; HEAD sem corpo; `Content-Disposition: inline`; caminho revalidado no PathGuard a cada acesso (404 `FILE_UNAVAILABLE` se indisponível; 410 se marcado indisponível) |
| GET | `/api/stream/files/:fileId/subtitles/:trackId.vtt` | Legendas **externas** SRT/VTT → WebVTT (≤ 10 MiB, mesma pasta do vídeo); outros formatos → 415 `SUBTITLE_FORMAT_UNSUPPORTED` |

## Playback/progresso

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| PUT | `/api/progress` | `playback.watch` | `{playableType: MEDIA_ITEM\|EPISODE, playableId, positionSeconds, durationSeconds, completed?, deviceName?}` → `{progress}`; posição ≥95% marca concluído; valida contra duração do servidor (400 `INVALID_PROGRESS`) |
| GET | `/api/progress?playableType=&playableId=` | `playback.watch` | Estado atual |
| GET | `/api/me/history` | `library.view` | Histórico (sessões de 30 min de inatividade), paginado |
| GET | `/api/me/favorites` / `/api/me/watchlist` | `library.view` | Cartões paginados |

## Administração

| Método | Rota | Permissão | Descrição |
|---|---|---|---|
| GET / PATCH | `/api/admin/settings/ui` | `settings.manage` | `{defaultUiVariant: "MINIMAL"\|"BETA"}`: lê/define o padrão do servidor |
| GET | `/api/admin/overview` | `admin.overview` | Números reais: acervo, serviços (banco/Redis com latência), sistema (cores, RAM, uptime; load médio nulo em Windows), armazenamento |
| GET | `/api/admin/users` | `user.manage` | Lista com papel/último login |
| POST | `/api/admin/users` | `user.manage` | `{name, email, password, roleId, isActive?}` |
| PATCH | `/api/admin/users/:id` | `user.manage` | Papel/ativo/senha (reset zera bloqueio; regras anti-último-admin em `access-rules`) |
| GET | `/api/admin/roles` | `role.manage`\|`user.manage`\|`library.manage` | Papéis + permissões + contagem de usuários |
| GET | `/api/admin/permissions` | `role.manage` | Catálogo de permissões |
| POST / PATCH | `/api/admin/roles` / `/api/admin/roles/:id` | `role.manage` | Criar/editar papéis (conceder só o que o ator possui) |
| GET | `/api/admin/sessions` | `session.manage` | Sessões ativas (até 500) com flag `current` |
| DELETE | `/api/admin/sessions/:id` | `session.manage` | Revoga (409 se atual; regras de papel-alvo) |
| GET | `/api/admin/audit-logs` | `logs.view` | Auditoria paginada (`page`, `limit` ≤ 200) |
| GET | `/api/admin/jobs` | `admin.access` | Jobs paginados; `?status=&type=` |
| POST | `/api/admin/jobs/:id/retry` | `admin.access` | 202; reempurra job encerrado |
| POST | `/api/admin/jobs/:id/cancel` | `admin.access` | Cancela job na fila/ativos no banco |

## Fora de escopo hoje

Não existem (planejados no ROADMAP): WebSocket/eventos em tempo real, HLS/transcodificação (`/api/transcode/*`), provedores de metadados, artes geradas, download/offline, backups, salas de exibição, notificações, API pública versionada para plugins, 2FA/controle parental.

## Notas de teste (integração)

O roteiro acima é exercitado por `scripts/integration.mjs`, incluindo: OPTIONS/POST/PATCH/HEAD/DELETE tus (offsets, chunked 411, excedente 413, 423, queda e retomada), retomada via tus-js-client real, duplicata por checksum → Inbox, item corrompido mantido, worker parado → fila persistente, scans idempotentes, legendas sidecar, commit in-place × organizado, Range 200/206/416 + traversal, progresso/histórico, `nextEpisode`, RBAC cruzado (User/Guest/Content Manager/Administrator), lockout de login, limpeza de jobs/temporários, montagem ausente e upgrade desde a migração inicial. Última execução registrada (28/12/2026, árvore 0.2.0-beta.2, PostgreSQL/Redis descartáveis): **183 verificações, 0 falhas** (inclui Não classificados, instalação sem local, recriação após upgrade, mover/lote/transferir e duplicados).
