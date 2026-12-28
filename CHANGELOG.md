# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/), aderente a [SemVer](https://semver.org/lang/pt-BR/) quando o projeto começar a publicar versões.

**Importante:** em 28/12/2026 o projeto ganhou seu primeiro versionamento e publicação de artefato: push em `Abacaximoon/nexora-0.1` (`main` commit `5dac6e1`, tag `v0.1.0`) e imagem **privada** no GHCR. Ainda **não há release GitHub pública nem versão estável anunciada**; `0.1.0` é a versão declarada nos `package.json`.

## [Não lançado]

Tudo abaixo estava na árvore de desenvolvimento até o primeiro push, em 28/12/2026 (`5dac6e1`, tag `v0.1.0`).

### Adicionado

- **Infraestrutura (v0.1)**: monorepo npm workspaces; schema Prisma com migrações `20261227000000_init`, `20261228000000_media_pipeline` e `20261229000000_processing_job_target_index`; scripts `generate-env.mjs`, `integration.mjs` e `run-optional.mjs`; Dockerfile multiestágio, entrypoint com PUID/PGID via gosu/tini e docker-compose com API, worker, PostgreSQL 17 e Redis 7 (rede interna, healthchecks, logging rotacionado) — **escritos e revisados; build validado na CI em 28/12/2026, execução da stack segue sem teste**.
- **Setup atômico**: `POST /api/setup` em transação única com advisory lock (`pg_advisory_xact_lock`), dupla checagem do flag `setup.completed`, criação de admin, papéis, locais e bibliotecas, pastas criadas só após aceite do banco e desfazidas em caso de falha; assistente frontend com 12 etapas validadas.
- **Autenticação e acesso**: login argon2id (64 MiB, 3 iterações) com semáforo de concorrência, sessões opacas com hash SHA-256, cookie `HttpOnly`/`SameSite=Lax`/`Secure` condicional, dispositivos, bloqueio progressivo (5→1 min, 8→5 min, 11→15 min), limite por IP, dummy hash para tempo uniforme; RBAC com 19 permissões e papéis padrão (Administrator, Content Manager, User, Guest, Kids) + `LibraryAccess` por biblioteca.
- **Armazenamento e bibliotecas**: locais com status `READY/READ_ONLY/MISSING/UNAVAILABLE`, uso por biblioteca, checagem manual, detecção de montagem desmontada via `filesystemId`, bibliotecas com múltiplos diretórios e pastas sem sobreposição.
- **Ingestão (v0.2 + adiantamento v0.3)**: servidor tus 1.0.0 (creation+termination) com reserva de espaço, locks por upload, retomada via `HEAD`, expiração configurável; central de transferências com pausa/continuação/cancelamento/reprocessamento e blocos de 64 MiB; importação automática com confiança ≥ 0.8; Caixa de Entrada com pré-visualização em streaming (Range), edição de sugestão, reprocessar, commit (inclusive no lugar, sem mover arquivos do armazenamento), ignorar/restaurar com lixeira lógica; scan de bibliotecas idempotente que preserva arquivos e decisões manuais; legendas sidecar `.pt-BR.srt` etc.
- **Catálogo e reprodução**: busca com `pg_trgm` sem sensibilidade a acento, filtros (tipo, gênero, ano, assistido, ordenações), Início com fileiras, detalhe de filme/série com temporadas/episódios, favoritos/minha lista, progresso com conclusão em ≥ 95%, histórico em sessões; streaming Direct Play com Range/HEAD, conversão SRT→VTT (≤ 10 MiB, UTF-8/UTF-16/CP1252), player com atalhos, PiP, tela cheia, velocidade, próximo episódio e retomada.
- **Administração**: visão geral com métricas reais (acervo, serviços, sistema, armazenamento), gestão de usuários/papéis/permissões com `assertWithinActor` e advisory lock de administradores, sessões ativas com revogação, registros de auditoria, tela de processamento com retry/cancel, botão de scan por biblioteca.
- **Plataforma API**: envelope de erro `{error:{code,message,details?}}`, paginação `{items,page,limit,total,totalPages}`, `/api/health` com degradação sem Redis, Swagger em `/api/docs` e `/api/openapi.json`, headers de segurança via helmet, `TRUST_PROXY`, tempo de requisição longo para uploads.
- **Frontend**: design system (tokens Tailwind 4, tema escuro, acento configurável), AppShell responsivo com navegação mobile, estados de carregamento/erro/vazio padronizados, PWA inicial (manifest; sem service worker).
- **Testes e ferramentas**: unitários por workspace (vitest — 166 casos passando em 28/12/2026: shared 17, media 51, api 62, worker 1, web 35), script de integração fim-a-fim com PostgreSQL/Redis/FFmpeg reais (137 verificações, 0 falhas) e suíte E2E Playwright com **10/10 aprovados em execução real** (34,4 s; desktop + mobile 390×844), com `playwright.config.ts`, ESLint 9 (`eslint.config.mjs`; `npm run lint` com 0 erros e 2 avisos) e scripts raiz `lint`/`lint:fix`/`test:e2e`; workflows `.github/workflows/ci.yml` (quality, e2e, docker sem push, audit) e `publish-ghcr.yml` (publicação só com confirmação explícita) — **validados estaticamente com actionlint 1.7.12 e executados com sucesso em 28/12/2026** (CI: run 52238077854; publicação privada: run 52238662305, workflow então simplificado para apenas dispatch manual na tag `v0.1.0` com `confirm=true`).
- **Resiliência verificada**: API e worker reiniciados com banco e arquivos mantidos — saúde `ok`, login, contagens do acervo, fileiras do Início e histórico preservados (28/12/2026).
- **Publicação inicial (28/12/2026, privada)**: push do `main` (`5dac6e1`) com tag `v0.1.0` em `Abacaximoon/nexora-0.1`; CI run 52238077854 verde (`quality` incl. integração, `e2e`, `docker` — compose base+dev, build, inspeção FFprobe, arquivos e `sh -n` —, `audit` com relatório completo não bloqueante); `publish-ghcr.yml` restrito a dispatch manual na tag `v0.1.0` com `confirm=true`, executado no run 52238662305 com verificação pós-push (repo e pacote PRIVATE, leitura anônima negada) da imagem `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` (digest `sha256:fbce3692dff2b3fa598dc3ba79ec62ebc14b24cad143c4be4efbde56a26644a0`). Subida da stack, pull no host e instalação Dockge/Proxmox **não testados** — a cargo do usuário.

### Corrigido

- (Revisão v0.3) `canDecide` da Caixa de Entrada passou a exigir o acesso real do papel à biblioteca do item — antes um editor com `media.edit_metadata` podia decidir itens de biblioteca que não podia ver; flags `canEdit/canDecide/canRestore` coerentes com as rotas (testes de integração cobrindo editor sem acesso → 404/403).
- (Revisão) Publicação de import passou a usar **hardlink atômico** quando possível (`placeFile`), com fallback de cópia+renomeação sob trava `.nexora-lock.tmp` em sistemas sem hardlink (exFAT/SMB); origem só é removida após confirmação do banco e nunca quando origem e destino são a mesma entrada.
- Retomada de upload após queda de conexão: offset reconciliado pelo tamanho real do arquivo (janela entre rename e gravação no banco conclui o upload em vez de travar).
- Scan não reabre itens ignorados cujo arquivo não mudou, e volta para revisão apenas quando o conteúdo mudou depois da decisão.
- Jobs de scan não duplicam mais quando disparados em corrida (`dedupeKey` única + índice `ProcessingJob(type,targetId,createdAt)`; API responde 200 com o job existente).
- Erros 500 de jobs não expõem caminhos absolutos do servidor em respostas de API.
- Consistência da documentação de metadados do repo: descrição do `package.json` raiz corrigida para UTF-8 ("Servidor de mídia pessoal self-hosted").
- Parser de nomes (`packages/shared/src/media-name.ts`) parou de tratar `.wmv`/`.flv`/`.iso` como extensões de mídia ao limpar nomes — elas não constam de `VIDEO_EXTENSIONS` e eram rejeitadas no upload/scan; comportamento alinhado com teste novo. (Pendência menor registrada: `.ssa` está em `SUBTITLE_EXTENSIONS` mas não na regex — não afeta vídeos.)
- Uploads de terceiros invisíveis entre usuários (dono ou Administrator; listagem filtrada; `owned` no DTO).

### Segurança

- FFprobe executa via `execFile` **sem shell** e com `-protocol_whitelist file` (conteúdo disfarçado de `.mp4` apontando para playlist não abre rede); rejeição de `hls`/`concat` no parse do probe; timeout e `maxBuffer` limitados.
- Reserva de espaço de upload (`NEXORA_UPLOAD_RESERVE_BYTES`, padrão 512 MiB) verificada no `POST`, a cada ~8 MiB gravados e revalidada no `PATCH` — disco cheio responde 507 sem corromper o banco alheio.
- Validações tus completas: `Tus-Resumable` (412), `Content-Length` obrigatório sem chunked (411), offset conflitante (409 + offset real), excesso (413), `Upload-Metadata` estrito (tamanho, pares, base64, UTF-8 válido), nomes sem caminho/controle, extensão permitida.
- `PathGuard` em todo acesso a arquivo: raízes `NEXORA_MEDIA_ROOTS`, resolução lexical + `realpath`, rejeição de symlink quebrado/escapante, caminho sempre revalidado a partir do banco.
- Cookie de sessão `HttpOnly` + `SameSite=Lax` + `Secure` condicional; checagem de `Origin` em métodos não seguros inclusive login/setup; CORS opt-in com `exposedHeaders` mínimos.
- Limite de payload JSON (256 kB), rate limit de login (por IP e por conta) e de setup (20/10 min), bloqueio progressivo com contador zerado apenas no sucesso.
- Senhas com política mínima (10–128, letras + número/símbolo) e argon2id; concorrência limitada para não estourar RAM.
- Locais somente leitura detectados nunca recebem gravação; exclusão automática de temporários restrita aos padrões `.nexora-*.tmp`/UUID próprios.
- Auditoria (`AuditLog`) das ações sensíveis: login/logout/falhas, setup, mudanças de usuário/papel/biblioteca, upload recebido/cancelado, importação, decisões da Inbox, revogação de sessão.

### Documentação

- Criados `README.md`, `AGENTS.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `DEVELOPMENT.md`, `TASKS.md` e `docs/API.md` (este conjunto), descrevendo o estado real pré-v1.0 e o que ainda não foi validado (Docker/Linux).

### Limitações conhecidas

- **A stack não foi executada em Docker/Linux** (host de desenvolvimento sem Docker); o build da imagem foi validado no job `docker` da CI (28/12/2026), mas pull autenticado, subida da stack e instalação (Dockge/Proxmox) seguem sem teste — verificação a cargo do usuário.
- Sem transcodificação/remux/HLS: MKV/HEVC podem não tocar no navegador; `HLS.js` está somente preparado no player.
- Player não troca faixas de áudio incorporadas nem exibe capítulos (dados já armazenados/expostos).
- Sem detecção de GPU, artes geradas, provedores externos, Together/WebSocket, downloads/offline, controle parental, 2FA, backup/restauração, lixeira de obras, editor em massa, notificações, plugins, músicas/fotos.
- Duplicidade só por checksum exato na importação (fingerprint de conteúdo pendente).
- API em instância única (locks em memória); Swagger público; setup exposto na rede até ser concluído; `TRUST_PROXY=0` atrás de proxy unifica limites por IP.
- Sem limite de velocidade de upload; retomada após reload exige reselecionar o arquivo.
- `.trash` de uploads ignorados nunca é limpa automaticamente.
- Não há licença definida (repositório privado); a CI rodou verde em 28/12/2026 e a `v0.1.0` foi publicada como **pacote privado** no GHCR — não há release pública nem artefato sob licença aberta.
- `npm audit` de produção passa sem críticas; o relatório completo (dev/ferramentas) ainda acusa alertas conhecidos (2 críticas, 6 altas, 4 moderadas na cadeia Prisma CLI/BullMQ/Vitest).
- `npm run lint` mantém 2 avisos `react-hooks/exhaustive-deps` (`Player.tsx`, `ExplorePage.tsx`); o build web gera chunks grandes (~798 kB principal; `hls.js` ~597 kB sob demanda).
- E2E cobriu apenas Chromium e o fluxo principal: reprodução MKV, seleção de pasta pelo SO, pausar/retomar na UI, papéis Guest/Kids/Content Manager e acessibilidade completa seguem sem cobertura automatizada.

### Notas de versão

- `0.1.0` (nos `package.json`) corresponde à linha de desenvolvimento que entrega a fundação (v0.1) + fatia vertical (v0.2) + adiantamentos da v0.3. Em 28/12/2026 recebeu a tag `v0.1.0` e virou **imagem privada** no GHCR. **Não anunciar como versão estável ou release pública.**
