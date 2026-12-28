# Roadmap Nexora (v0.1.0 → v1.0.0)

Fases conforme o briefing original do projeto (itens resumidos aqui). **Sem prazos prometidos.** Status reflete o código do repositório e as execuções de teste registradas em 28/12/2026 (detalhes em [TASKS.md](TASKS.md)).

Legenda: **Entregue** · **Parcial** · **Pendente**

## v0.1.0 — Fundação — Entregue

- Monorepo npm workspaces (api, worker, web; database, shared, config, media, catalog), TypeScript estrito, scripts de build/typecheck/test.
- Schema Prisma com migrações aditivas/versionadas (pg_trgm, CHECKs, índices) e pipeline `prisma migrate`.
- Setup atômico (advisory lock do PostgreSQL + transação única + pastas reversíveis) com assistente de 12 etapas no frontend.
- Identidade base: argon2id, sessões opacas com hash no banco, cookie HttpOnly/SameSite/Secure condicional, lockout progressivo, limite por IP.
- Papéis + permissões + `LibraryAccess`, locais de armazenamento com status, skeleton do design system.
- Config validada (`packages/config`), `.env.example`, `generate-env.mjs` (segredos aleatórios; testado).
- **Ressalva:** tudo validado em Windows/dev; a via Docker/Linux segue sem execução.

## v0.2.0 — Biblioteca funcional — Entregue (com ressalva Docker/Linux)

- Identificação por nome de arquivo/pasta + FFprobe (resolução, codecs, HDR, faixas, duração, capítulos).
- Upload básico (tus creation) com validações de protocolo e reserva de espaço.
- Indexação/registro obra→versão→arquivo, bibliotecas com múltiplos diretórios, scan preservando arquivos.
- Catálogo navegável: Início com fileiras, Explorar/busca com filtros, detalhe de filme e série.
- **Direct Play MP4** com HTTP Range (200/206/416/HEAD) no player customizado (atalhos, PiP, tela cheia, velocidade).
- Progresso, retomada, histórico, favoritos e "minha lista".
- Administração essencial: visão geral real, bibliotecas, armazenamento, usuários/papéis, sessões, logs e jobs.
- Aceitação verificada: integração com PostgreSQL/Redis/FFmpeg reais — **137 verificações, 0 falhas**; E2E Playwright — **10/10 aprovados**; persistência confirmada após reinício de API/worker.

## v0.3.0 — Upload avançado — Parcial

Entregue:

- Upload **retomável** completo (64 MiB por bloco no cliente, pausa/continuação/cancelamento/reprocessamento, retomada de offset via HEAD, lock por upload, 409/411/413/423/507 tratados).
- Seleção de arquivos e **central de transferências** persistente com velocidade/ETA e histórico por usuário.
- **Caixa de Entrada**: pré-visualização (Range), edição da sugestão, reprocessar, commit (organizar, manter nome, versão, importação no lugar), ignorar/restaurar (lixeira lógica), flags `canEdit/canDecide/canRestore`.
- Organização automática na importação (hardlink atômico/cópia+renomeação) com duplicata por checksum SHA-256 direcionada à Inbox.

Pendente/parcial:

- **Parcial** — duplicados: só checksum exato; fingerprint de conteúdo parcial e UI de conflitos ficam pendentes.
- **Parcial** — retomada após F5 exige reselecionar o arquivo no navegador (estado tus no servidor persiste).
- **Pendente** — editor em massa.
- **Pendente** — limite de velocidade de upload no servidor.
- **Pendente** — envio de árvore de pasta inteira pelo SO (a seleção aceita arquivos; o E2E não cobre pasta pelo diálogo nativo).

## v0.4.0 — Organização e metadados — Parcial

Entregue adiantado: identificação automática por nome/pasta, **edição manual de metadados** (título, ano, sinopse, classificação, gêneros, `lockedFields` resistentes a re-scan), correção de episódio, dados técnicos via **FFprobe** e **scan** que mantém decisões do usuário.

Pendente:

- Provedores externos de metadados (TMDB; AniList para anime) com `ExternalMetadata`.
- Geração de pôsteres/miniaturas e artes (hoje: fallback com inicial do título).
- Coleções do usuário e **multi-versão na UI** (modelo de dados já suporta versões; falta gestão).
- Busca interativa de correspondência na Caixa de Entrada/detalhe.
- Animes avançados (fansubs, nomeações complexas), lixeira/restauração de obras.

## v0.5.0 — Player avançado — Parcial

Entregue: player customizado completo para Direct Play (resume com contagem, histórico, favoritos na face, legendas externas SRT/VTT convertidas em WebVTT, velocidade, PiP, atalhos de teclado, próximo episódio, painel técnico), dados de faixas/capítulos já armazenados e expostos pela API.

Pendente:

- **Troca de faixas de áudio** incorporadas no player (a UI avisa que depende de transcodificação).
- **Capítulos na UI** (dados prontos; sem navegação).
- Legendas ASS/SSA estilizadas e faixas embutidas como legenda.
- Nota: HLS.js já está integrado ao player **pronto** para o método HLS da v0.6; hoje o backend só responde `DIRECT_PLAY`.

## v0.6.0 — Transcodificação — Pendente

- Transcodificação/remux sob demanda (FFmpeg; tabelas `TranscodeSession` e permissão `playback.transcode` já no modelo).
- HLS real servindo as playlists que o player consome; perfis/qualidades.
- Aceleração por hardware (a detecção atual responde "não implementada").
- Fallback automático quando o navegador não decodifica (MKV/HEVC).

## v0.7.0 — Administração completa — Parcial

Entregue: visão geral com métricas reais (acervo/serviços/sistema/armazenamento), gestão de usuários/papéis/permissões com regras anti-escalada (`assertWithinActor`, lock de administradores), sessões com revogação, armazenamento, registros de auditoria e central de jobs (retry/cancel).

Pendente:

- Controle parental por classificação + PIN por perfil (hoje o Kids é só um papel; `access.ts` marca a filtragem para fase futura).
- 2FA.
- Backups/restauração primeiro-class (`/backups` e tabela `Backup` reservados).
- Diagnósticos mais amplos (testes de rede/proxy, verificação profunda de biblioteca, estado do worker na UI).

## v0.8.0 — Recursos compartilhados — Pendente

- Nexora Together: salas sincronizadas (`WatchRoom` no schema), **WebSocket** (inexistente — hoje há polling) e chat.
- Downloads para offline, PWA completa (service worker; manifest já existe).
- Notificações in-app (tabela pronta) e integrações/webhooks; API de plugins.

## v0.9.0 — Estabilização — Parcial

Entregue: suítes reais — unitários (166 passando), integração fim-a-fim (137 verificações), E2E Playwright 10/10 inclusive mobile 390×844; lint ESLint 0 erros; typecheck/build limpos; persistência verificada após reinício; CI escrita (`ci.yml`: quality, e2e, docker, audit), validada estaticamente com actionlint 1.7.12 e **executada com sucesso em 28/12/2026** (run 52238077854, commit `5dac6e1`/tag `v0.1.0`).

Pendente:

- **Validar a stack em Docker/Linux no ambiente real** (pull autenticado, entrypoint/PUID/PGID em runtime, healthchecks, SIGTERM, montagens `:ro`, hardlink cross-volume real) — o build da imagem já foi validado no job `docker` da CI; execução e instalação (Dockge/Proxmox) a cargo do usuário.
- Auditoria de acessibilidade/teclado além do coberto no E2E; compatibilidade multi-navegador; simulações de migração em produção real e upgrade entre versões publicadas.

## v1.0.0 — Primeira versão estável — Pendente

- Apps nativos/clientes de TV sobre a API documentada.
- Publicação versionada (GHCR via `publish-ghcr.yml`, dispatch manual com `confirm`; **estreou em 28/12/2026 publicando `v0.1.0` como pacote privado** — run 52238662305) com semver pleno e notas de release públicas ainda pendentes.
- Multi-instância (locks compartilhados fora da memória), endurecimento (Swagger autenticado, se decidido), observabilidade.
- **Critérios de promoção para estável:** todas as fases v0.x com aceitação verificada, incl. CI verde na versão alvo (verde desde 28/12/2026) e validação da stack em Docker/Linux; E2E multi-navegador; política de **licença definida e publicada** (hoje inexistente); janela de bugfix sem regressão crítica; procedimento de upgrade testado.

## Fora das fases de vídeo (versões futuras, conforme briefing)

Músicas e fotos ficam explicitamente **depois** do ciclo de vídeo (não pertencem a v0.x/v1.0).

## Nota de honestidade

`0.1.0` é a versão nos `package.json`; em 28/12/2026 recebeu tag `v0.1.0` e uma **imagem privada** no GHCR, sem release pública nem anúncio de estabilidade. Itens **Entregue** têm código + testes registrados (execuções locais e CI de 28/12/2026); a execução real da stack em Docker/Linux (pull, Dockge/Proxmox) permanece pendente — a cargo do usuário.
