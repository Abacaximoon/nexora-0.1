# TASKS.md — acompanhamento de implementação

Consolidado do repositório (pré-v1.0, árvore **`0.2.0-beta.1`**). **Resultados da coluna "Registrado" são das execuções reais de 28/12/2026 no host Windows de desenvolvimento (Node 24.23.0, PostgreSQL 17.6, Redis 8.12.2, FFmpeg/FFprobe 9.1).** A sessão de documentação não reexecutou as suítes (sem Node no ambiente do documentador); os números vêm do registro do desenvolvimento daquela data e foram conferidos contra o código (arquivos, migrações, spec de E2E e contagens de testes onde possível). A fase 0.2 é **desenvolvimento local privado**: sem push, sem CI executada nesta árvore, sem publicação, sem execução em Docker. Linhas marcadas "(histórico 0.1)" registram eventos de 28/12/2026 da linha anterior, mantidos como referência datada.

Legenda: **Concluído** · **Parcial** · **Pendente** · **Bloqueado**

## 1. Resultados de teste registrados (28/12/2026, árvore 0.2.0-beta.1)

| Verificação | Resultado | Observação |
|---|---|---|
| `npm run lint` | **Saída 0 — 0 erros, 0 avisos** | os 2 avisos `react-hooks/exhaustive-deps` da linha 0.1 foram resolvidos |
| `npm run typecheck` | **Saída 0** | todos os workspaces |
| `npm run build` | **Saída 0** | build do web: `index` 817,87 kB (263,67 kB gzip) + CSS 75,78 kB; `hls.js` 597,45 kB carregado **só sob demanda**; aviso do Vite de chunk > 500 kB |
| Unitários (`npm test`) | **~218 passando + 1 skip** | por workspace: shared 17 (conferido no arquivo: 2+12 do `it.each`+2+1) · media 50 + 1 skip (`probe-safety` sem `FFMPEG_PATH`/`FFPROBE_PATH`; 51 com env) · api 78 · worker 1 · web 62 · scripts 10 (`node --test`: `version`, `check-image`, `check-ghcr-private`) |
| `npm run version:sync` | **Concluído** | versão única no `package.json` raiz replica em workspaces, lockfile e `compose.yaml`; `scripts/version.test.mjs` acusa divergência |
| Migrações | **Aditivas** | `20261230000000_ui_variant` e `20261231000000_default_accent_color` somam-se às 3 da 0.1; bancos 0.1.0 aplicam com `prisma migrate deploy` sem perda (o default novo de cor não reescreve linhas antigas) |
| Integração (`npm run test:integration`) | **154 verificações OK, 0 falhas** | PostgreSQL 17.6 + Redis 8.12.2 + FFmpeg 9.1 reais; inclui **upgrade desde a migração inicial com dados preexistentes** e `migrate diff` migrações×schema sem diferença; cobre `nextEpisode` (incl. travessia de temporadas e especiais) e preferências de interface |
| E2E (`npm run test:e2e`) | **11/11 em duas execuções completas** | Chromium, desktop + celular emulado; a segunda contra servidor **recriado do zero**; cobre setup pelo assistente, upload/edição/favoritos/lista, player/progresso/retomada/histórico, série + próximo episódio, Inbox (revisar/ignorar/restaurar), explorar/visão geral/jobs, scan, **as duas interfaces**, usuário comum/permissões e mobile sem rolagem horizontal; no console apenas o 401 esperado de `/api/auth/me` pré-login; evidências em `test-results/e2e/` (ignorada pelo git). Reexecutar exige servidor limpo |
| Auditoria de interface (0.2) | **Correções aplicadas e cobertas pelas suítes** | player (retry contínuo, legenda pós-retry, controles ocultos inertes, menu "Mais"/painel em telas estreitas, progresso serializado, próximo episódio sem baixar a série), uploads (polling em lote, central acompanhando até 500 envios em páginas de 100, aviso de rede, nunca preso em "Processando"), diálogos (não fecham em loading, scroll/z-index), acessibilidade (headings, "Mais" ativo, `aria-live`, área de clique), busca/"Voltar" na biblioteca com limite 200, `StaleNotice`, invalidação de cache específica, cards otimistas |
| Permissões | **Ajuste concluído** | Content Manager acessa gerenciamento de bibliotecas e armazenamento; catálogo atual é de **18 permissões** (as docs antigas citavam 19 — conferido contra o código, inclusive no tag `v0.1.0`) |
| `npm audit` (produção) | **Passa** (registro 28/12/2026) | 0 críticas em `--omit=dev --audit-level=critical` |
| `npm audit` (completo) | **Alertas conhecidos** | 2 críticas apenas em dev/ferramentas (cadeia Vitest), 6 altas, 4 moderadas (Prisma CLI/BullMQ); o job `audit` da CI bloqueia só críticas de produção |
| Workflows de CI | **Pendente nesta árvore** | `ci.yml` atualizado (valida o `compose.yaml` único, build sem push); a árvore 0.2 **não foi enviada ao GitHub**, logo não rodou na CI. Histórico 0.1: run 52238077854 verde em 28/12/2026 (commit `5dac6e1`, tag `v0.1.0`) |
| Publicação GHCR | **Nenhuma nesta fase** | Histórico 0.1 (28/12/2026, privados): `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` (run 52238662305) e `ghcr.io/abacaximoon/nexora:v0.1.0` (run 52241584341) — ver §7. Nada da 0.2 foi publicado; publicação futura exige autorização explícita |
| Docker/Linux (execução real) | **Não executado** | `docker build`/`docker compose up`/`config` **não rodaram** para o `compose.yaml` único e o Dockerfile consolidado da 0.2; tamanho real da imagem desconhecido; o host de desenvolvimento não tem Docker. Build validado na CI só existe para a linha 0.1 (arquivos antigos) |
| Persistência pós-reinício | **Confirmada na linha 0.1** (28/12/2026) | health `ok`, login, acervo e histórico mantidos após parar/subir API e worker; na 0.2 a retomada é exercitada pelo E2E 3/4 e pela recriação do servidor na segunda execução |

## 2. O que NÃO foi executado/validado (limites honestos desta fase)

- **Docker**: build da imagem, `docker compose up`, validação do `compose.yaml`, healthchecks em runtime, PUID/PGID, SIGTERM, montagens `:ro` e tamanho real da imagem.
- **Publicação**: nenhum push/CI/tag/imagem/release da 0.2.0-beta.1 (restrição da fase: local privado).
- **Dispositivos e navegadores**: teste em aparelho real/iOS; Safari/Firefox; leitor de tela; zoom de 200%.
- **E2E**: fluxo do **Content Manager** (correção de permissão validada em testes menores, sem cenário E2E próprio); no assistente, o **modo rápido conduzido até o fim** (o setup ocorre 1× por servidor limpo) e a escolha "reduzir animações" dentro do assistente.
- **Backend com app aberto no Windows**: `prisma generate` falha com EPERM se API/worker estiverem rodando — editar backend exige parar os processos (prática registrada, não bug do produto).

## 3. Fases (nomes conforme ROADMAP.md)

### v0.1.0 — Fundação — Concluído (ressalva: Docker/Linux)

Monorepo/workspaces/tsconfig; schema + migrações; setup atômico; auth completa; RBAC + `LibraryAccess`; armazenamento com status/`filesystemId`; `config` validado; `generate-env`; design system base. (Na época, assistente de 12 etapas e 4 arquivos de compose — substituídos na 0.2.)

### v0.2.0 — Biblioteca funcional — Concluído (ressalva: Docker/Linux)

Identificação + FFprobe; importação atômica; scan idempotente; catálogo (home, busca trigram, detalhe); Direct Play com Range; player customizado; progresso/histórico/favoritos/lista; admin essencial. Aceitações reexecutadas na 0.2.0-beta.1: integração 154/154 e E2E 11/11 (duas execuções).

### 0.2.0-beta.1 — linha atual (28/12/2026, não publicada) — Concluído em dev local

Duas interfaces (Beta + Minimalista) com seleção por usuário/padrão do servidor; assistente de instalação novo (rápido 4 / avançado 11 etapas, rascunho sem senha); `nextEpisode` no backend; preferências `uiVariant`/`accentColor`/`reduceMotion`; apresentação BETA com aviso de desenvolvimento; auditoria de UI/fluxos corrigida; Docker consolidado (um compose, build local, `NEXORA_DATA_PATH`); migrações `ui_variant` e `default_accent_color`. **Pendente:** validação Docker real desta configuração e execução da CI (sem push nesta fase).

### v0.3.0 — Upload avançado — Parcial

Concluído: tus retomável (64 MiB, pausar/continuar/cancelar/reprocessar), central de transferências com polling em lote (acompanha até 500 envios), Inbox completa com preview/reprocessar/commit/ignorar/restaurar e flags `canEdit/canDecide/canRestore`, organização automática, duplicata por checksum.

| Item | Status |
|---|---|
| Duplicados por fingerprint (hash parcial) + UI de conflitos | Pendente (só checksum exato) |
| Retomar após F5 sem reselecionar o arquivo | Parcial (estado tus no servidor persiste; `File` não) |
| Editor em massa | Pendente |
| Limite de velocidade de upload | Pendente |
| Envio de pasta inteira pelo diálogo do SO | Pendente (não coberto pelo E2E) |

### v0.4.0 — Organização e metadados — Parcial

Concluído adiantado: identificação automática, edição manual de metadados com `lockedFields`, correção de episódio, dados técnicos via FFprobe, scan preservando decisão do usuário. **Pendente (e declarado como tal no assistente):** provedores TMDB/AniList, geração de pôsteres/miniaturas, busca de correspondência na UI, coleções, gestão de múltiplas versões, animes avançados, lixeira de obras.

### v0.5.0 — Player avançado — Parcial

Concluído: player Direct Play com legendas SRT/VTT, velocidade, PiP, atalhos, próximo episódio via `nextEpisode` do backend, retomada, painel técnico, retry de stream. Pendente: troca de faixas de áudio incorporadas, capítulos na UI (dados já armazenados/expostos), ASS/SSA.

### v0.6.0 — Transcodificação — Pendente

Transcodificação/remux/HLS real, aceleração por hardware (detecção de GPU devolve "não implementada"), fallback para MKV/HEVC. O assistente avançado informa que a etapa não está disponível. Job types `TRANSCODE`/`METADATA`/`THUMBNAIL`/`SUBTITLE` existem no enum; o worker os rejeita como não suportados. `hls.js` já está no frontend, carregado sob demanda.

### v0.7.0 — Administração completa — Parcial

Concluído: visão geral real, usuários/papéis/permissões com anti-escalada, sessões/revogação, armazenamento, auditoria, jobs com retry/cancel e **Aparência com padrão de interface do servidor** (`settings.manage`). Pendente: controle parental/PIN, 2FA, backup/restauração, diagnósticos ampliados.

### v0.8.0 — Recursos compartilhados — Pendente

Together/salas, WebSocket (polling atual), chat, downloads/offline, service worker PWA, notificações, integrações, API de plugins.

### v0.9.0 — Estabilização — Parcial

Concluído: suítes reais na árvore 0.2 (unit ~218+1 skip, integração 154, E2E 11/11 em duas execuções), lint 0/0, typecheck/build limpos, teste de sincronia de versão. Pendente: **validar Docker/Linux em execução real**, CI nesta árvore (sem push na fase atual), acessibilidade/teclado além do E2E, multi-navegador, aparelho real, upgrade testado sobre instalação Docker 0.1→0.2 (procedimento documentado, não executado).

### v1.0.0 — Primeira versão estável — Pendente

Apps nativos/TV, semver pleno com releases públicas, multi-instância, endurecimento, **licença definida** (ainda inexistente). Publicações históricas privadas de 28/12/2026 referem-se à `v0.1.0` (§7).

## 4. Funcionalidades — inventário

### Concluídas (implementadas e com testes registrados)

Setup atômico com **assistente novo (rápido 4 / avançado 11 etapas, rascunho retomável sem senha, resumo editável)** · **duas interfaces completas (Beta e Minimalista) na mesma API** com lazy loading do bundle Beta · login/sessões/RBAC/LibraryAccess · preferências por usuário (`uiVariant`/`uiVariantOverride`/`accentColor`/`reduceMotion`) + padrão do servidor (Administração → Aparência) · bibliotecas multi-diretório · armazenamento com status/deduplicação de filesystem · upload tus retomável com polling em lote e aviso de falha de rede · central de transferências · Caixa de Entrada (preview/edição/reprocessar/commit/ignorar/restaurar) · importação automática · scan de bibliotecas · identificação por nome + FFprobe · Direct Play com HTTP Range · legendas externas SRT/VTT · progresso serializado/histórico/favoritos/lista · Início/busca (limite 200)/detalhe · player customizado com retry e `nextEpisode` · administração (visão geral, bibliotecas, armazenamento, usuários/papéis, sessões, logs, jobs, aparências) · health/Swagger/auditoria · `versionName` + selo/aviso de beta na UI · UI responsiva (E2E desktop + celular emulado) · lint/typecheck/build limpos · version:sync testado · persistência pós-reinício (linha 0.1).

### Parciais

- Duplicidade (só checksum exato).
- Retomada após reload (reseleção de arquivo necessária).
- Fallback visual de capas (sem geração/provedores).
- PWA (só manifest), HLS (só `hls.js` sob demanda no player), metadados (só nome+probe; assistente declara pendências).
- Player: sem faixas de áudio incorporadas/capítulos na UI.
- E2E: 11 cenários verdes em duas execuções, mas só Chromium; sem Content Manager, MKV, seleção de pasta pelo SO, pausar-upload na UI, Guest/Kids.
- Docker: configuração consolidada e documentada, porém **nunca executada nesta versão**.

### Pendentes/bloqueadas

Transcodificação/remux/HLS real · aceleração por hardware · artes geradas · TMDB/AniList · animes avançados · coleções/avaliações · Together/WebSocket/chat · downloads/offline/SW · controle parental/PIN · 2FA · backup/restauração · lixeira de obras · editor em massa · duplicados por fingerprint · limite de velocidade de upload · notificações · integrações/plugins · apps nativos/TV. **Bloqueado por decisão de fase:** validação Docker real e execução de CI/publicação da 0.2 — o host de desenvolvimento não tem Docker e a fase é local privada; publicar exige autorização do dono. Músicas/fotos ficam para versões futuras (depois do vídeo).

## 5. Limitações vigentes

- API em instância única (travas de upload/Inbox em memória).
- `TRUST_PROXY` errado degrada limites/IPs (ver SECURITY.md); Swagger público; setup exposto na rede até conclusão.
- MKV/HEVC podem não tocar sem transcodificação; sem troca de áudio incorporado/capítulos no player; metadados externos não implementados (o assistente informa).
- `.trash` de uploads ignorados nunca é limpo automaticamente; sem limite de velocidade de upload.
- `npm audit` completo acusa alertas conhecidos em dev/ferramentas (2 críticos, 6 altos, 4 moderados); produção sem críticas (registro 28/12/2026).
- Build web gera chunk principal grande (~818 kB; aviso do Vite) — `hls.js` vai separado e sob demanda.
- A configuração Docker da 0.2 nunca foi construída/subida; tamanho e comportamento reais da imagem são desconhecidos até validar.
- Licença não definida; repositório privado; nada da 0.2 foi publicado. Referências históricas de GHCR (§7) **não** são o caminho de instalação da 0.2 — a imagem é compilada localmente.

## 6. Docker/Compose: comparação e upgrade 0.1 → 0.2

| Aspecto | Linha 0.1 (histórico, arquivos removidos) | Atual 0.2.0-beta.1 |
|---|---|---|
| Arquivos | 4 compose (~400 linhas somadas: `docker-compose.yml` 124, `docker-compose.dev.yml` 13, `docker-compose.hd.yml` 140, `docker-compose.download.yml` 123) + `Dockerfile.download` | **1 `compose.yaml` (140 linhas)** + Dockerfile único em `infrastructure/docker/` |
| Obtenção da imagem | `NEXORA_IMAGE`/GHCR privado como via de distribuição de teste | **Build local** `nexora:0.2.0-beta.1` (`pull_policy: build`); worker reutiliza a mesma imagem; nenhum registro necessário |
| Dados | volumes nomeados por pasta (`uploads`, `backups`…) + `NEXORA_MEDIA_PATH`/`/HD/nexora` | um `NEXORA_DATA_PATH` (padrão `./data`) com `media`/`uploads`/`cache`/`transcode`/`backups` criados automaticamente; `config`, `postgres-data`, `redis-data` permanecem volumes nomeados |
| Variáveis obrigatórias | além das senhas, caminhos/imagens | só `POSTGRES_PASSWORD` e `REDIS_PASSWORD` |
| Portas | 8585 publicada | igual; PostgreSQL/Redis apenas na rede interna |

**Upgrade de uma instalação 0.1.0 (procedimento documentado em docs/DOCKER.md, ainda não executado em Docker real):** o banco migra sozinho (`prisma migrate deploy` no entrypoint da API); mídia em `./media` ou `/HD/nexora/media` deve ser apontada em `NEXORA_DATA_PATH/media`; **uploads/backups que estavam em volumes nomeados precisam ser copiados para `NEXORA_DATA_PATH/uploads` com a stack parada e backup do banco feito antes**.

**Ponto de restauração local:** tag `pre-0.2.0` (= commit `73cc7fc`, "ponto local antes da 0.2.0-beta.1") e o zip `nexora-pre-0.2.0.zip` na pasta pai do projeto; `git checkout pre-0.2.0` reverte a árvore se necessário. **Não apagar volumes nem banco** ao voltar.

## 7. Registro histórico de distribuição (linha 0.1 — 28/12/2026, privado)

Mantido como referência datada; **não se aplica à instalação da 0.2** (compose local único, sem GHCR):

- Push do `main` (`5dac6e1`, tag `v0.1.0`) em `Abacaximoon/nexora-0.1`; CI run 52238077854 verde (quality com integração, e2e, docker sem push, audit); `publish-ghcr.yml` run 52238662305 publicou `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` como **pacote privado** (digest `sha256:fbce3692…26644a0`; repo e pacote PRIVATE, leitura anônima negada na verificação pós-push).
- CI do commit `d1c7b8a` (run 52241577044) verde nos quatro trabalhos; `publish-download-image.yml` (run 52241584341) criou `ghcr.io/abacaximoon/nexora:v0.1.0` (privado após o envio, digest `sha256:e452ed46…15c4aa1`), com inspeção de camadas e teste da stack no runner Linux. Pendências da época (tornar `nexora` público, teste no Dockge) ficaram **sem efeito prático** com a consolidação 0.2: a instalação deixou de depender de registro e os workflows de publicação permanecem manuais e travados na tag `v0.1.0`.
- Em nenhum momento houve release pública, anúncio de estabilidade ou licença.

## 8. Observações do repositório (sessão de documentação 28/12/2026)

1. **Correções de consistência aplicadas nesta revisão:** contagem de permissões era "19" nas docs — o catálogo atual (e o do tag `v0.1.0`) tem **18** códigos; `docs/API.md` citava `VALIDATION_FAILED`, código inexistente — o pipe real lança `VALIDATION_ERROR`; números de suítes desatualizados (166/137/10-10 → 218/154/11-11) substituídos pelos registros da reexecução 0.2, com os antigos mantidos como histórico datado.
2. **Pendência menor conhecida:** a regex `EXTENSION` de `packages/shared/src/media-name.ts` não remove `.ssa` ao interpretar nomes (a extensão consta de `SUBTITLE_EXTENSIONS`); não afeta vídeos.
3. **Edições concorrentes:** README, CHANGELOG, SECURITY, DEVELOPMENT (tabelas de env/Docker), `docs/API.md`, `docs/DOCKER.md` e `docs/LICENSES.md` receberam edições parciais das sessões de backend/infra; esta revisão completou a coerência entre arquivos. `compose.yaml` ainda não estava versionado (arquivo novo, untracked) — os demais docs refletem a árvore observada ao final.
4. **Nada foi commitado/publicado por esta sessão de documentação** (por restrição da fase e por regra do projeto).

## 9. Próximos passos (sem prazos)

1. Executar a stack 0.2 em Docker real (build, subida, healthchecks, PUID/PGID, `:ro`, hardlink cross-volume) — hoje **bloqueada** pela ausência de Docker no host; a cargo do usuário quando houver ambiente.
2. Validar o upgrade 0.1→0.2 sobre uma instalação Docker real (cópia de volumes → `NEXORA_DATA_PATH`).
3. Decidir se/quando a árvore 0.2 será enviada ao GitHub (push + CI) e se a publicação futura (só com autorização) substitui os workflows travados em `v0.1.0`.
4. Cobrir no E2E: Content Manager, modo rápido até a conclusão, "reduzir animações" pelo assistente, MKV no navegador, seleção de pasta, pausar/retomar na UI.
5. Acessibilidade além do E2E (leitor de tela, zoom 200%), multi-navegador e aparelho real.
6. Avaliar redução do chunk principal do web (aviso do Vite > 500 kB).
7. Decidir licença com o mantenedor (repositório segue privado; sem licença, nada é redistribuível).
8. Avançar v0.3 residual (editor em massa, rate limit de upload, fingerprint) ou priorizar v0.4 — decisão do dono.
