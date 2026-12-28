# TASKS.md — acompanhamento de implementação

Consolidado do repositório (pré-v1.0). **Resultados da coluna "Registrado" são das execuções reais de 28/12/2026 no host Windows (Node 24.23.0, PostgreSQL 17.6, Redis 8.12.2, FFmpeg/FFprobe 9.1).** A sessão de documentação não reexecutou as suítes (sem Node no ambiente do documentador); os números abaixo vêm do registro do desenvolvimento daquela data. As linhas de CI/publicação registram as evidências confirmadas de 28/12/2026 em `Abacaximoon/nexora-0.1` (GitHub Actions).

Legenda: **Concluído** · **Parcial** · **Pendente** · **Bloqueado**

## 1. Resultados de teste registrados (28/12/2026)

| Verificação | Resultado | Observação |
|---|---|---|
| `npm run lint` | **Saída 0** — 0 erros, 2 avisos | `react-hooks/exhaustive-deps` em `apps/web/src/features/player/Player.tsx` e `apps/web/src/pages/ExplorePage.tsx` |
| `npm run typecheck` | **Saída 0** | todos os workspaces |
| `npm run build` | **Saída 0** | aviso do Vite: chunks > 500 kB (principal ~798 kB; `hls.js` ~597 kB, carregado sob demanda) |
| Unitários (`npm test`) | **166 passando**: shared 17 · media 51 · api 62 · worker 1 · web 35 | media com `FFMPEG_PATH`/`FFPROBE_PATH` definidos; sem eles, 50 passam + 1 skip (`probe-safety`) |
| Integração (`npm run test:integration`) | **137 verificações OK, 0 falhas** | PostgreSQL 17.6 + Redis + FFmpeg 9.1 reais; vídeos gerados com FFmpeg |
| E2E (`npm run test:e2e`) | **10/10 em 34,4 s** (uma execução completa) | contra API+worker+banco+Redis+FFmpeg em execução, servidor limpo; sem erros JS de página (apenas 401 esperado de `/api/auth/me` pré-login); evidências em `test-results/e2e/` (17 PNGs desktop, 6 mobile, `console.log`) — pasta ignorada pelo git. Reexecutar exige servidor limpo |
| Persistência pós-reinício | **Confirmada** | API e worker parados/reiniciados com banco e arquivos mantidos: `health=ok`, login admin, bibliotecas Filmes 2 / Séries 1, visão geral `movies=2, series=1, episodes=3, users=2, libraries=2`, Início com `continueWatching/recentlyAdded/movies/series/favorites/watchlist/mostWatched/unwatched`, histórico restaurado em ~1,3 s |
| `scripts/generate-env.mjs` | **Testado** | `.env` com segredos de 64 hex e URLs coerentes |
| `npm audit` (produção) | **Passa** | 0 críticas em `--omit=dev --audit-level=critical` |
| `npm audit` (completo) | **Alertas conhecidos** | 2 críticas apenas em dev/ferramentas, 6 altas, 4 moderadas (cadeia Prisma CLI/BullMQ/Vitest); o job `audit` da CI bloqueia só críticas de produção |
| Workflows de CI | **Executados e aprovados em 28/12/2026** | Push `main` commit `5dac6e1` + tag `v0.1.0` em `Abacaximoon/nexora-0.1`; run 52238077854 verde: `quality` (incl. integração), `e2e`, `docker` (compose base+dev, build, inspeção FFprobe, arquivos e `sh -n`) e `audit` (relatório completo registrado, não bloqueante) |
| Publicação GHCR | **Concluída em 28/12/2026 (privada)** | `publish-ghcr.yml` agora é só dispatch manual (tag `v0.1.0`, `confirm=true`); run 52238662305 passou; verificação pós-push: repo e pacote PRIVATE, leitura anônima negada; `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` digest `sha256:fbce3692dff2b3fa598dc3ba79ec62ebc14b24cad143c4be4efbde56a26644a0` |
| Docker/Linux (execução real) | **Pendente — responsabilidade do usuário** | O build da imagem foi validado no job `docker` da CI; porém subida da stack, `pull` autenticado no host Docker e instalação no Dockge/Proxmox **não foram testados**; entrypoint em runtime, PUID/PGID, healthchecks, SIGTERM, `:ro` e hardlink cross-volume real seguem sem validação em host |

## 2. Fases (nomes conforme ROADMAP.md)

### v0.1.0 — Fundação — Concluído (ressalva: Docker/Linux)

Monorepo/workspaces/tsconfig; schema + 3 migrações versionadas; setup atômico com assistente de 12 etapas; auth completa (argon2id, sessão opaca, lockout, limites); RBAC + `LibraryAccess`; armazenamento com status/`filesystemId`; `config` validado; `generate-env`; Dockerfiles/Compose **escritos**; design system base. Testes unitários/integração cobrem a fase.

### v0.2.0 — Biblioteca funcional — Concluído (ressalva: Docker/Linux)

Identificação + FFprobe; importação atômica; scan idempotente preservando decisões; catálogo (home, busca trigram, detalhe); Direct Play com Range; player customizado; progresso/histórico/favoritos/lista; admin essencial (visão geral, bibliotecas, armazenamento, usuários/papéis, sessões, logs, jobs). Aceitações verdes: integração 137/137 e E2E 10/10.

### v0.3.0 — Upload avançado — Parcial

Concluído: tus retomável (64 MiB, pausar/continuar/cancelar/reprocessar), central de transferências, Inbox completa com preview/reprocessar/commit/ignorar/restaurar e flags `canEdit/canDecide/canRestore`, organização automática, duplicata por checksum.

| Item | Status |
|---|---|
| Duplicados por fingerprint (hash parcial) + UI de conflitos | Pendente (só checksum exato) |
| Retomar após F5 sem reselecionar o arquivo | Parcial (estado tus no servidor persiste; `File` não) |
| Editor em massa | Pendente |
| Limite de velocidade de upload | Pendente |
| Envio de pasta inteira pelo diálogo do SO | Pendente (não coberto pelo E2E) |

### v0.4.0 — Organização e metadados — Parcial

Concluído adiantado: identificação automática, edição manual de metadados com `lockedFields`, correção de episódio, dados técnicos via FFprobe, scan preservando decisão do usuário. Pendente: provedores TMDB/AniList, geração de pôsteres/miniaturas, busca de correspondência na UI, coleções, gestão de múltiplas versões, animes avançados, lixeira de obras.

### v0.5.0 — Player avançado — Parcial

Concluído: player Direct Play com legendas SRT/VTT, velocidade, PiP, atalhos, próximo episódio, retomada, painel técnico. Pendente: troca de faixas de áudio incorporadas, capítulos na UI (dados já armazenados/expostos), ASS/SSA.

### v0.6.0 — Transcodificação — Pendente

Transcodificação/remux/HLS real, aceleração por hardware (detecção de GPU devolve "não implementada"), fallback para MKV/HEVC. Job types `TRANSCODE`/`METADATA`/`THUMBNAIL`/`SUBTITLE` já existem no enum; o worker os rejeita como não suportados.

### v0.7.0 — Administração completa — Parcial

Concluído: overview real, usuários/papéis/permissões com regras anti-escalada, sessões/revogação, armazenamento, auditoria, jobs com retry/cancel. Pendente: controle parental/PIN, 2FA, backup/restauração, diagnósticos ampliados.

### v0.8.0 — Recursos compartilhados — Pendente

Together/salas, WebSocket (polling atual), chat, downloads/offline, service worker PWA, notificações, integrações, API de plugins.

### v0.9.0 — Estabilização — Parcial

Concluído: suítes reais (unit 166, integração 137, E2E 10/10), lint/typecheck/build limpos, persistência pós-reinício verificada, CI escrita, validada estaticamente e **executada com sucesso no GitHub em 28/12/2026** (run 52238077854).
Pendente: **validar Docker/Linux em execução real** (subida da stack, pull autenticado, Dockge/Proxmox — do usuário; o build já foi validado no job `docker` da CI), acessibilidade/teclado além do E2E, multi-navegador, simulações de upgrade/migração em produção.

### v1.0.0 — Primeira versão estável — Pendente

Apps nativos/TV, semver pleno com releases públicas (a **primeira publicação GHCR ocorreu em 28/12/2026**: `v0.1.0` como pacote privado, run 52238662305), multi-instância, endurecimento, **licença definida** (ainda inexistente).

## 3. Funcionalidades — inventário

### Concluídas (implementadas e com testes registrados)

Setup atômico (12 etapas) · login/sessões/RBAC/LibraryAccess · bibliotecas multi-diretório · armazenamento com status/deduplicação de filesystem · upload tus retomável · central de transferências · Caixa de Entrada (preview/edição/reprocessar/commit/ignorar/restaurar) · importação automática · scan de bibliotecas · identificação por nome + FFprobe · Direct Play com HTTP Range · legendas externas SRT/VTT · progresso/histórico/favoritos/lista · Início/busca/detalhe · player customizado · administração (visão geral, bibliotecas, armazenamento, usuários/papéis, sessões, logs, jobs) · health/Swagger/auditoria · UI responsiva (E2E mobile 390×844) · lint + CI escrita, validada estaticamente e **executada com sucesso em 28/12/2026** · publicação privada da imagem `v0.1.0` no GHCR em 28/12/2026 · persistência pós-reinício.

### Parciais

- Duplicidade (só checksum exato).
- Retomada após reload (reseleção de arquivo necessária).
- Fallback visual de capas (sem geração/provedores).
- PWA (só manifest), HLS (só player), metadados (só nome+probe).
- Player: sem faixas de áudio/capítulos na UI.
- E2E: verde, mas 1 execução, Chromium apenas, sem MKV/pasta/pausar-upload/Guest/Kids/Content Manager.

### Pendentes/bloqueadas

Transcodificação/remux/HLS real · aceleração por hardware · artes geradas · TMDB/AniList · animes avançados · coleções/avaliações · Together/WebSocket/chat · downloads/offline/SW · controle parental/PIN · 2FA · backup/restauração · lixeira de obras · editor em massa · duplicados por fingerprint · limite de velocidade de upload · notificações · integrações/plugins · apps nativos/TV · **validação Docker/Linux em execução real (subida da stack, pull autenticado e instalação Dockge/Proxmox — Pendente, do usuário; build e publicação da imagem `v0.1.0` privada já confirmados na CI de 28/12/2026)**. Músicas/fotos ficam para versões futuras (depois do vídeo).

## 4. Limitações vigentes

- API em instância única (travas de upload/Inbox em memória).
- `TRUST_PROXY` errado degrada limites/IPs (ver SECURITY.md); Swagger público; setup exposto na rede até conclusão.
- MKV/HEVC podem não tocar sem transcodificação; sem troca de áudio incorporado/capítulos no player.
- `.trash` de uploads ignorados nunca é limpo automaticamente; sem limite de velocidade de upload.
- `npm audit` completo acusa alertas conhecidos em dev/ferramentas (2 críticos, 6 altos, 4 moderados); produção sem críticas.
- Build web gera chunks grandes (~798 kB principal; hls.js sob demanda) — sem code-splitting adicional até agora.
- Licença não definida; repositório privado. Em 28/12/2026 houve o primeiro push (`main` `5dac6e1`, tag `v0.1.0`) e a imagem foi publicada como **pacote privado** no GHCR; sem release pública e sem licença, nada é redistribuível.

## 5. Próximos passos (sem prazos)

1. ~~Commit/push + primeira execução da CI~~ — **feito em 28/12/2026** (run 52238077854 verde). Registrar novas execuções aqui.
2. ~~Confirmar a publicação da imagem~~ — **feito em 28/12/2026** (`ghcr.io/abacaximoon/nexora-0.1:v0.1.0`, pacote privado; run 52238662305; digest `sha256:fbce3692…26644a0`).
3. Validar em ambiente real (responsabilidade do usuário): `pull` autenticado no host Docker, subida da stack no Dockge/Proxmox, entrypoint em runtime (PUID/PGID, healthchecks, SIGTERM, `:ro`, hardlink cross-volume).
4. Resolver os 2 avisos de lint e avaliar code-splitting do bundle web.
5. Decidir licença com o mantenedor (repositório e pacote seguem privados).
6. Avançar v0.3 residual (editor em massa, rate limit de upload, fingerprint) ou priorizar v0.4 — decisão do dono.

## 6. Observações do repositório (não corrigidas nesta sessão)

1. **Pendência menor**: a regex `EXTENSION` de `packages/shared/src/media-name.ts` não remove `.ssa` ao interpretar nomes (a extensão consta de `SUBTITLE_EXTENSIONS`); não afeta vídeos — alinhar na próxima iteração.
2. **Histórico de versionamento**: na primeira verificação de 28/12/2026 a branch `main` local ainda não tinha commits. No mesmo dia o push foi feito em `Abacaximoon/nexora-0.1` (`main` commit `5dac6e1`, tag `v0.1.0`), com CI verde (run 52238077854) e publicação privada da imagem (run 52238662305). Verificações posteriores devem ser refeitas aqui, não presumidas.
3. **Edições concorrentes**: durante a redação da documentação, `eslint.config.mjs`, `playwright.config.ts`, `tests/e2e/`, `.github/workflows/`, `.gitignore` (test-results/playwright-report) e scripts raiz (`lint`, `test:e2e`) foram adicionados por sessões paralelas; os docs refletem o estado observado ao final.

### Preparo de distribuição documentado (28/12/2026)

- `README.md` reescrito (curto, pt-BR): o que é, o que já foi feito, requisitos, exemplo no Dockge e limitações separados; sem afirmar publicação, CI executada ou instalação validada.
- `docs/DOCKER.md`: fluxo previsto de instalação via **Dockge com o `docker-compose.yml` completo** (sem `docker-compose.dev.yml`, que só serve para build local fora do Dockge); imagem privada `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` já como default do Compose; token `read:packages` **apenas no ambiente de pull** (docker login no host / auth file compartilhado com o Dockge), nunca em YAML/`.env`; `POSTGRES_PASSWORD`/`REDIS_PASSWORD` distintos, aleatórios e hex no `.env` (`scripts/generate-env.mjs`).
- Até o registro de 28/12/2026 nada havia sido executado em Docker; no mesmo dia o **build da imagem foi validado no job `docker` da CI** (run 52238077854) e a `v0.1.0` foi **publicada como pacote privado** (run 52238662305). A execução real — pull autenticado, subida da stack, instalação no Dockge/Proxmox — permanece **Pendente**, a cargo do usuário.

### Correções de consistência já aplicadas (28/12/2026)

- `package.json` raiz: descrição corrigida para UTF-8 ("Servidor de mídia pessoal self-hosted").
- `media-name.ts`: parou de remover `.wmv`/`.flv`/`.iso` (não suportadas por `VIDEO_EXTENSIONS`), com teste novo.

## Distribuição para download — 28/12/2026 (atualização)

- A [CI de d1c7b8a](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52241577044) passou nos quatro trabalhos. O relatório completo de dependências não é bloqueante.
- A [imagem separada](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52241584341) `ghcr.io/abacaximoon/nexora:v0.1.0` passou pela inspeção das camadas e pelo teste da stack no runner Linux, com SPA, API, PostgreSQL e Redis saudáveis. Digest: `sha256:e452ed46a20c11233ba732dfe380926e557f622ca33ad5845c401949415c4aa1`.
- O pacote novo ainda estava privado após o envio. Pendente: liberar somente `nexora`, verificar download anônimo e testar no Dockge. Manter `nexora-0.1` e o repositório privados. Usar `docker-compose.download.yml` e remover a variável `NEXORA_IMAGE` antiga do `.env` ou atualizar seu valor.
