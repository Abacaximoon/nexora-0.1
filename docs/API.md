# API do Nexora

Referência resumida dos endpoints **reais** implementados em `apps/api/src/**`. A especificação viva é o Swagger: `GET /api/docs` (UI) e `GET /api/openapi.json` (JSON), ligados por padrão só fora de produção (`NEXORA_API_DOCS`), gerados do próprio código (NestJS 11 + `@nestjs/swagger`, versão `0.2.5`). Este documento foi conferido contra os controllers; em divergência, o código/Swagger vencem.

## Convenções

- **Prefixo**: tudo sob `/api`. Em dev: `http://localhost:8585/api`; no Docker, porta 8585 (única publicada).
- **Autenticação**: cookie de sessão `nexora_session_http` ou, com cookie Secure, `nexora_session_https` (HttpOnly, SameSite=Lax); o servidor lê só o do modo em que roda, além do antigo `nexora_session`. Login/logout/setup abaixo. Não há tokens de API nesta fase.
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
| GET | `/api/setup/status` | pública | `{needsSetup, serverName, language, version, versionName, defaultUiVariant, hardware, skipAvailable}` + `availableRoots` **apenas antes** de concluir o setup; `skipAvailable: true` somente quando `needsSetup` **e** o modo de teste (`NEXORA_SETUP_SKIP`) está ativo |
| POST | `/api/setup` | pública (rate limit 20/10 min por IP) | Cria admin + locais + bibliotecas atomicamente. Obrigatórios só `language`, `serverName` e `admin{name,email,password}` (modo rápido); opcionais `storageLocations`, `libraries`, `transcode`, `appearance`, `uiVariant` (`MINIMAL\|BETA`, vira o padrão do servidor); 201 com `{user}` + cookie de sessão; 409 `SETUP_ALREADY_COMPLETED`; 400 `WEAK_PASSWORD`/`DUPLICATE_STORAGE`/`STORAGE_NOT_FOUND`/`LIBRARY_FOLDER_OVERLAP` |
| POST | `/api/setup/skip` | pública durante o setup (**sem corpo**; **modo de teste 0.2.5**, gate `NEXORA_SETUP_SKIP`; mesmo rate limit 20/10 min por IP e checagem de `Origin` do guard) | **"Pular configuração"**: cria o admin de testes `Administrador de testes` / `admin@nexora.local` com senha forte aleatória, as settings padrão (`setup.completed` com `skipped: true`), a biblioteca de sistema **Não classificados** (+ `.nexora-unclassified` no primeiro local gravável; cadastra um local se não houver), sessão e auditoria `setup.skipped`, tudo sob a mesma advisory lock do setup. **201** `{ user, credentials: { email, password } }` (`SetupSkipResponse`) + cookie de sessão — a senha é devolvida **uma única vez**, só o hash argon2 fica no banco e nada dela vai para log/auditoria/armazenamento do navegador. Erros: **403 `SETUP_SKIP_DISABLED`** (modo desligado), **409 `SETUP_ALREADY_COMPLETED`** (já configurado, inclusive após `POST /api/setup`; dois cliques simultâneos → um 201 e um 409), **429** (rate limit). Desligado por padrão em produção/Docker — nunca habilitar em servidor exposto |
| POST | `/api/auth/login` | pública | `{email, password, deviceName?}` → 200 `{user}` + cookie; erros 401 genéricos; 429 por IP; lockout progressivo por conta |
| POST | `/api/auth/logout` | sessão | 204; revoga a sessão atual |
| GET | `/api/auth/me` | sessão | `{user}` (id, nome, e-mail, papel, permissões, preferências) |
| POST | `/api/auth/password` | sessão | `{currentPassword, newPassword}` → 204; encerra as outras sessões. 400 `CURRENT_PASSWORD_INVALID`, `WEAK_PASSWORD` ou `PASSWORD_UNCHANGED`; 429 após 10 tentativas em 15 min |
| GET | `/api/auth/sessions` | sessão | Sessões ativas da própria conta: `id`, `deviceName`, `ipAddress`, `userAgent`, `createdAt`, `lastSeenAt`, `current` |
| DELETE | `/api/auth/sessions` | sessão | 204; encerra todas as outras |
| DELETE | `/api/auth/sessions/:id` | sessão | 204; 404 se não for da própria conta ou for a atual |
| PATCH | `/api/auth/preferences` | sessão | `{uiVariant?, accentColor?, reduceMotion?, defaultLibraryId?, hideEmptySystemLibrary?, duplicatePolicy?}` (ao menos um) altera só a própria preferência; omitido mantém, `null` volta ao padrão (`hideEmptySystemLibrary` e `duplicatePolicy` não aceitam `null`) → 200 `{user}`; 400 `VALIDATION_ERROR`; 404 se `defaultLibraryId` não for visível |

### Interface (`uiVariant`)

`uiVariant` (`MINIMAL` ou `BETA`) continua aceito e gravado por compatibilidade. As duas opções sempre foram o mesmo desenho e, desde a 0.3.0, a interface não oferece mais a escolha.

### Demais preferências

`user.preferences` traz os valores efetivos: `language`, `theme`, `coverSize`, `accentColor` e `reduceMotion`.
No PATCH, `uiVariant` aceita `MINIMAL\|BETA`; `accentColor` aceita `#ECEAE4` (padrão), `#F0A3AE`,
`#E9B872`, `#8FBCE6` ou `#9CCB9A` (sem diferenciar maiúsculas; constantes `ACCENT_COLORS` em `packages/shared`); `reduceMotion` é
booleano (padrão `false`). Cores da paleta anterior à 0.3.0 continuam gravadas e são devolvidas como a mais próxima da atual.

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
| GET | `/api/media/:id` | — | Detalhe completo (obra, temporadas/episódios, versões com arquivos/faixas/`convertible`, progresso, `lockedFields`, `posterUrl`/`backdropUrl`/`stillUrl` — ver "Artes") |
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

## Artes (`library.view`)

| Método | Rota | Descrição |
|---|---|---|
| GET/HEAD | `/api/artwork/:id` | JPEG **gerado a partir do próprio vídeo**. Exige sessão (`401` sem cookie válido) e a permissão `library.view` **mais** a visibilidade por biblioteca da obra dona (a série, no caso de episódio): sem acesso, arte inexistente ou arquivo ausente do cache respondem **404** `NOT_FOUND` — deliberadamente sem 403, para não revelar existência (GET é método seguro; o 403 de `Origin` não se aplica). Resposta `Content-Type: image/jpeg` com `Content-Length` e `Cache-Control: private, max-age=604800, immutable` (o id muda quando a imagem é refeita, então a URL nunca fica desatualizada); `HEAD` sem corpo. Serve **somente** arte local produzida pelo worker cujo `localPath` casa com o padrão estrito `thumbnails/<uuid>.jpg` — sem subpastas, sem `..`, sem caminho absoluto — e nunca expõe caminhos do servidor em erros |

`posterUrl`, `backdropUrl` e `stillUrl` trazem `/api/artwork/<id>` quando há arte local gerada, ou a URL externa (`remoteUrl`) quando houver arte fornecida por metadados — os dois continuam `null` enquanto a imagem não existe. O worker extrai um quadro em momento determinístico entre 15% e 80% da duração, fixo por item (jobs `THUMBNAIL`, com prioridade menor que os demais), nos presets: still do episódio **640×360**, fundo da obra **1280×720** e pôster **480×720** (recorte central 2:3; capa e fundo saem do mesmo quadro). O enfileiramento acontece ao importar um envio, ao **comitar** na Caixa de Entrada e no **Escanear** (arquivo novo/alterado, backfill do acervo já indexado, recriação de imagens apagadas do cache e de capa/fundo de série que faltarem). **Escanear** a biblioteca gera o que falta no acervo antigo. As imagens ficam em `NEXORA_CACHE_DIR/thumbnails` (`/cache` no Docker); a limpeza periódica apaga as que nenhum registro referencia há mais de 1 h (só nomes gerados pelo Nexora). Se o job mais recente de um arquivo **falhou de verdade** na extração, o backfill automático fica suspenso 24 h; mudança de conteúdo sempre reenfileira, e a fila de jobs (admin) resume o resultado ("N imagens geradas, N sem imagem").

## Stream (`playback.watch`)

| Método | Rota | Descrição |
|---|---|---|
| GET/HEAD | `/api/stream/files/:fileId` | Arquivo com HTTP Range: 200 (Accept-Ranges) / 206 + `Content-Range` / 416 `RANGE_NOT_SATISFIABLE`; HEAD sem corpo; `Content-Disposition: inline`; caminho revalidado no PathGuard a cada acesso (404 `FILE_UNAVAILABLE` se indisponível; 410 se marcado indisponível) |
| GET/HEAD | `/api/stream/files/:fileId/download` | O arquivo original como anexo; exige `library.view` e `media.download`, com Range |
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

## TMDB (metadados externos — 0.2.6)

Porteira dupla: **credencial + consentimento** (`ready = configured && consent`). Nenhuma chamada sai do servidor sem os dois. A credencial **nunca** é devolvida pela API (settings mostram só `source`/`credentialType`). Tipos em `packages/shared/src/types.ts` (`TmdbSettings`, `TmdbSearchResult`, `TmdbItemState`, `TmdbJobRef`, `TmdbTestResult`, `CommunityRating`, `CastMember`); erros no envelope padrão.

### Administração (`settings.manage`)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/admin/tmdb` | `TmdbSettings` (inclui `consent`, `autoEnrich`, `ready`, `language: "pt-BR"`, `lastError`, `counts` de vínculos, `activeJob` do lote, `attribution`) |
| PATCH | `/api/admin/tmdb` | `{consent?, autoEnrich?}`; `autoEnrich: true` sem consentimento → 400 `TMDB_CONSENT_REQUIRED`; `consent: false` desliga o automático |
| PUT | `/api/admin/tmdb/credential` | `{credential}` — token de leitura v4 ou chave v3; inválida → 400 `TMDB_CREDENTIAL_INVALID`; credencial vinda do ambiente → 409 `TMDB_CREDENTIAL_FROM_ENV`. Cifrada AES-256-GCM no banco (chave em `NEXORA_CONFIG_DIR/tmdb.key`) |
| DELETE | `/api/admin/tmdb/credential` | Remove a do painel (mesmo 409 se a origem for env) |
| POST | `/api/admin/tmdb/test` | `TmdbTestResult`; sem credencial/consentimento → 409 `TMDB_NOT_READY`; rate limit local por usuário (429) |
| POST | `/api/admin/tmdb/reprocess` | 202 `TmdbJobRef` (job `'bulk'`); `{libraryId?, refresh?}`; inclui "Não classificados"; sem `refresh` só tenta `NONE/AMBIGUOUS/NOT_FOUND` (`UNLINKED` é pulado); com `refresh: true` atualiza também vinculados |

### Por obra (`library.view` + `media.edit_metadata`)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/media/:id/tmdb/search?query=&year=&ignoreYear=` | `{results: TmdbSearchResult[]}` (imagem via `/api/metadata/preview/:file`); sem `query`/`year` usa título+ano da obra |
| PUT | `/api/media/:id/tmdb` | `{tmdbId, mediaType: "movie"\|"tv"}` → 202 `TmdbJobRef`; série só aceita `tv`, demais só `movie` → 400 `TMDB_TYPE_MISMATCH` |
| POST | `/api/media/:id/tmdb/refresh` | 202 `TmdbJobRef` |
| DELETE | `/api/media/:id/tmdb` | 204; remove os dados do TMDB e **restaura os valores anteriores** (`lockedFields` intocado) |

- `GET /api/media/:id` ganha `tmdb: {status: NONE\|PENDING\|MATCHED\|AMBIGUOUS\|NOT_FOUND\|UNLINKED, tmdbId, mediaType, manual, fetchedAt, error}`, `rating: {average, votes} \| null` e `cast: CastMember[]` (+ pôster por temporada); `tmdb.ready` só aparece a quem tem `media.edit_metadata`. Temporadas/episódios recebem título/descrição/imagem quando existirem. Clientes repetem o GET enquanto `status === 'PENDING'`; na falha o status volta e `tmdb.error` traz a mensagem.
- Falhas do provedor: 502 `TMDB_AUTH_FAILED`, 502 `TMDB_UNAVAILABLE`, 429 `TMDB_RATE_LIMITED`. Jobs `METADATA` aparecem em `/api/admin/jobs` (`targetId` = obra ou `'bulk'`; `result` por obra `{outcome: matched\|ambiguous\|notFound\|skipped}`, por lote `{total, matched, ambiguous, notFound, skipped, failed}`).
- Imagens do TMDB são servidas pela rota autenticada existente: artes em `GET /api/artwork/:id` (cache `tmdb/<sha256-32>.jpg`) e prévias de busca em `GET /api/metadata/preview/:file` (expira em 7 dias). Hosts fixos: `https://api.themoviedb.org/3` e `https://image.tmdb.org/t/p`; `NEXORA_TMDB_TEST_URL` só fora de produção, loopback.

## TVmaze (metadados de séries — 0.2.7, sem chave)

Segundo provedor, **sem credencial**; porteira única é o **consentimento próprio** (`ready = consent`, separado do TMDB; desligado em instalação nova e em upgrade). Envia **somente título da série (e ids)**; **só séries** (400 `TVMAZE_SERIES_ONLY`). **Um provedor por obra**: vinculada/pendente no outro → 409 `METADATA_OTHER_PROVIDER` até desvincular. Automático/lote nunca sobrescrevem vínculo, edição manual ou `lockedFields`; TVmaze preenche **apenas campos vazios** (textos podem vir em inglês; gêneros traduzidos). Tipos em `packages/shared/src/types.ts` (`TvmazeSettings`, `TvmazeSearchResult`, `TvmazeItemState`, `MetadataAttribution`, `LooseEpisode`).

### Administração (`settings.manage`)

| Método | Rota | Descrição |
|---|---|---|
| GET / PATCH | `/api/admin/tvmaze` | `TvmazeSettings`; PATCH `{consent?, autoEnrich?}` (automático sem consentimento → 400 `TVMAZE_CONSENT_REQUIRED`; retirar consentimento desliga o automático) |
| POST | `/api/admin/tvmaze/test` | `{ok, message}`; sem consentimento → 409 `TVMAZE_NOT_READY` |
| POST | `/api/admin/tvmaze/reprocess` | 202 `{jobId, status}`; `{libraryId?, refresh?}`; acervo inteiro **só séries**, inclui "Não classificados"; sem `refresh` só tenta não vinculados (`UNLINKED` pulado) |

### Por obra (`library.view` + `media.edit_metadata`) e episódios soltos

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/media/:id/tvmaze/search?query=&year=&ignoreYear=` | `{results}` (sem query usa título+ano; `posterUrl` = rota autenticada de prévia) |
| PUT / POST refresh / DELETE | `/api/media/:id/tvmaze` (+ `/refresh`) | 202 job; DELETE 204 restaura valores anteriores e **desliga o automático para a obra**; PUT também ajusta **ano/data de estreia** (distinção de remakes; ambíguo nunca é escolhido sozinho) |
| GET | `/api/media/:id/loose-episodes` | `{candidates}` — "filmes" soltos compatíveis com a série (numeração absoluta marcável; existentes viram **outra versão**) |
| POST | `/api/media/:id/loose-episodes` | `{items:[{itemId, season, episode}]}` → `{grouped}`; 409 `LOOSE_EPISODE_UNAVAILABLE` se o item mudou/está em outra biblioteca/tem vínculo/campo travado. **Seleção sempre manual** (sem pré-seleção, sem desfazer automático; ambíguas fora da lista). Arquivos não são movidos; progresso/favoritos preservados |

- `GET /api/media/:id` ganha `tvmaze` (null fora de séries; `ready?` só para quem edita), `rating.source` (`tmdb`/`tvmaze`; TVmaze **sem contagem de votos** → UI esconde) e `attribution` (obra com dados TVmaze: exibir **sempre** "Dados e imagens: TVmaze" + CC BY-SA 4.0 com links). Jobs `METADATA` agora trazem `provider: 'tmdb' | 'tvmaze'`. Previews em `GET /api/metadata/tvmaze-preview/:size/:folder/:file` (autenticado; `media.edit_metadata`).

## Motor de metadados (0.2.8, sem chave)

Provedores `anilist`, `jikan`, `kitsu` e `wikidata`; porteira única é o **consentimento próprio** (desligado em instalação nova e em upgrade; `POST /api/setup` aceita `metadataConsent: true`, que autoriza e liga a identificação automática). Tipos em `packages/shared/src/types.ts` (`EngineSettings`, `EngineDashboard`, `EngineItemState`, `EngineItemMetadata`, `EngineSearchResponse`). Erros com códigos `METADATA_*` (`METADATA_CONSENT_REQUIRED`, `METADATA_NOT_LINKED`, `METADATA_PROVIDER_UNAVAILABLE`, `METADATA_PROVIDER_UNSUPPORTED`, `METADATA_UNAVAILABLE` 503).

### Administração (`settings.manage`)

| Método | Rota | Resposta / corpo |
| --- | --- | --- |
| GET / PATCH | `/api/admin/metadata` | `EngineDashboard`; PATCH com qualquer campo de `EngineSettingsUpdate` (ligar o automático sem consentimento → 400 `METADATA_CONSENT_REQUIRED`). `concurrency` vale a partir do próximo reinício da API (`auto` = 2; 1–4) |
| POST | `/api/admin/metadata/test` | `{ok, message, providers}`; busca real nos provedores ligados (10/min) |
| POST | `/api/admin/metadata/reprocess` | 202 `{jobId, status}`; `{libraryId?, refresh?}`; sem `refresh` só tenta obras não vinculadas (`UNLINKED` pulado) |

### Por obra (`library.view` + `media.edit_metadata`)

| Método | Rota | Resposta / corpo |
| --- | --- | --- |
| GET | `/api/media/:id/metadata` | `{state, history}` |
| GET | `/api/media/:id/metadata/search?query=&year=&ignoreYear=&provider=` | `{results, failed}` (30/min) |
| POST | `/api/media/:id/metadata/identify` | 202 job; `{provider, externalId, year?, grouping?}` |
| POST | `/api/media/:id/metadata/refresh` | 202 job; exige vínculo (409 `METADATA_NOT_LINKED`) |
| POST | `/api/media/:id/metadata/grouping` | 202 job; `{grouping: group\|separate}` |
| DELETE | `/api/media/:id/metadata` | 204; desfaz o vínculo, cancela pedidos na fila e refaz miniaturas locais |
| DELETE | `/api/media/:id/metadata/images` | 200 `{removed}`; `{kind: poster\|backdrop\|still, episodeId?}` (`still` exige episódio da obra). Só remove imagens baixadas pelo motor; os arquivos do cache ficam |
| POST | `/api/media/:id/metadata/restore` | `{state}`; `{historyId}` |
| POST | `/api/media/:id/thumbnails/regenerate` | `{queued}`; `{episodeId?}` |
| GET / HEAD | `/api/metadata/engine-preview/:provider/:file` | imagem JPEG/PNG de resultado de busca |

- `GET /api/media/:id` ganha `engine: EngineItemState`. Enquanto `engine.status === 'PENDING'` o cliente repete o GET; se o pedido falhar, o estado anterior volta e `engine.error` explica.
- Os jobs do motor são `METADATA` na fila `nexora-metadata-engine`, consumida pela própria API.

## Fora de escopo hoje

Não existem (planejados no ROADMAP): WebSocket/eventos em tempo real, HLS/transcodificação (`/api/transcode/*`), **logotipos e coleções** vindos de provedores (apenas obras relacionadas são oferecidas; trailer só via AniList) (**TMDB existe desde a 0.2.6**, **TVmaze desde a 0.2.7** e, **desde a 0.2.8, o motor de metadados sem chave inclui AniList/Jikan/Kitsu/Wikidata+Wikipédia** — seções acima; as artes locais continuam geradas pelo worker — ver "Artes"), busca assistida por IA, download/offline, backups, salas de exibição, notificações, API pública versionada para plugins, 2FA/controle parental.

## Notas de teste (integração)

O roteiro acima é exercitado por `scripts/integration.mjs`, incluindo: OPTIONS/POST/PATCH/HEAD/DELETE tus (offsets, chunked 411, excedente 413, 423, queda e retomada), retomada via tus-js-client real, duplicata por checksum → Inbox, item corrompido mantido, worker parado → fila persistente, scans idempotentes, legendas sidecar, commit in-place × organizado, Range 200/206/416 + traversal, progresso/histórico, `nextEpisode`, RBAC cruzado (User/Guest/Content Manager/Administrator), lockout de login, limpeza de jobs/temporários, montagem ausente e upgrade desde a migração inicial. Desde a 0.2.5 o roteiro também cobre **artes** (`/api/artwork/:id` servindo JPEG válido, 401 sem sessão e 404 sem acesso, `HEAD`, cabeçalhos de cache, miniatura batendo com o quadro sorteado, miniaturas diferentes entre episódios, recriação após apagar o cache pelo Escanear e limpeza de órfãs) e o **"Pular configuração"** (com o gate ligado no script): 403 `SETUP_SKIP_DISABLED` sem criar nada, 201 + cookie com `{user, credentials}`, `Origin` de outro site recusado, dois cliques simultâneos (um 201, um 409, sob a mesma advisory lock), login com as credenciais devolvidas, biblioteca de sistema criada, 409 após setup normal e limpeza do banco separado ao final. Última execução **registrada** (28/12/2026, árvore **0.2.5**, PostgreSQL/Redis/FFmpeg reais em instâncias isoladas): **221 verificações, 0 falhas** — **não reexecutada na rodada de documentação que restaurou as duas interfaces (Minimalista/Beta); o backend de artes e o skip não mudaram desde então**. Na **0.2.7** entrou o roteiro **TVmaze** (`scripts/integration-tvmaze.mjs`, simulado em loopback): registro da rodada 29/12/2026 — **integração 350 verificações OK** com PostgreSQL/Redis/FFmpeg reais e **provedores externos simulados** (TMDB incluído) + **661 testes unitários passando (3 pulados; 45 shared/66 media/248 API/73 worker/180 web/49 scripts)**; **E2E 19/19 + 2/2** (API local real). Dos E2E opcionais, **2 do TVmaze foram executados contra a API real e passaram** ("Ben 10" 2005, ID 951, pôster/still). **Nenhum teste com credencial/serviço TMDB real.** Registros anteriores por árvore em `TASKS.md` (histórico: beta.2/beta.3 — 186; beta.1 — 154; linha 0.1 — 137; primeira medição da 0.2.5, antes do skip — 204).
