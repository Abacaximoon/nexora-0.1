# Roadmap Nexora (v0.1.0 → v1.0.0)


## Ordem atual até a 1.0 (definida em 30/12/2026)

| Versão | Foco |
|---|---|
| 0.4 | Licença, Docker e HTTPS testados numa máquina de verdade, backup e restauração |
| 0.5 | Conversão de vídeo (MKV/HEVC), troca de áudio e legendas embutidas |
| 0.6 | Correções do que os primeiros usuários encontrarem |
| 1.0-rc | Só correções, por cerca de 4 semanas |
| 1.0 | Somente se a rc passar sem perda de dados nem erro grave |

As fases abaixo são o plano original e ficam como histórico. Onde divergirem desta tabela, vale a tabela.

Fases conforme o briefing original do projeto (itens resumidos aqui). **Sem prazos prometidos.** Status reflete o código da árvore **`0.2.7`** (release de referência [v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7); imagem de referência `ghcr.io/abacaximoon/nexora:v0.2.7`/`:latest`, linux/amd64): **TVmaze para séries sem chave** (consentimento próprio), **episódios soltos** e painel unificado **Administração → Metadados**; **sem migração nova**; validação inicial (suítes + integração com provedores simulados + E2E com API local real) registrada em `TASKS.md`; provedores contra os serviços reais e servidor do usuário: não validados. Linhas anteriores — **`0.2.6`** (histórico; TMDB com credencial pessoal; publicada em 29/12/2026: release [v0.2.6](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.6), tag `e322131`; imagens `ghcr.io/abacaximoon/nexora:v0.2.6`/`:latest` — publicação run [52453243396](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52453243396); CI verde — run [52452394806](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52452394806): integração 296/0 TMDB simulado, 19 E2E) e **`0.2.5`** (histórico; artes locais FFmpeg; publicada 29/12/2026, release [v0.2.5](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5), tag `ba0e9ac`; CI run [52439880882](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52439880882) verde; imagem `ghcr.io/abacaximoon/nexora:v0.2.5` — run 52443560893). Contexto histórico: a `0.2.0-beta.3` foi publicada como pré-release privada com código-fonte e imagem Docker privada (commit `395915a` na `main` do repositório, privado à época, tag `v0.2.0-beta.3`, [release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3) sem assets binários); a CI passou em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)) e, com autorização, a imagem foi publicada no pacote privado do GHCR do projeto (run 52363117144; no mesmo dia, cópia no público — run 52367134349). A subida real da stack em Docker no host do usuário e o upgrade com dados da 0.1 seguem sem teste. Registros datados por versão em `TASKS.md`. Registros datados de 28/12/2026 pertencem às árvores 0.1/0.2.0-beta.1 e valem como histórico; a tag `v0.2.0-beta.2` ficou como histórico, sem pré-release — sua CI passou em testes/integração e auditoria, mas falhou no build da imagem (compilação web) e no cenário E2E 18 no Linux ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)). A tag `v0.1.0` e sua imagem GHCR privada são registros históricos da linha 0.1.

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
- Aceitação verificada (registro 28/12/2026): integração com PostgreSQL/Redis/FFmpeg reais e E2E Playwright. Na linha 0.2.0-beta.1 as suítes foram ampliadas e reexecutadas no mesmo dia: **154 verificações de integração, 0 falhas** e **E2E 11/11 em duas execuções** (a segunda contra servidor recriado do zero). A execução histórica da linha 0.1 registrou 137 verificações e 10/10, com persistência confirmada após reinício de API/worker.

### v0.2.0-beta.1 — linha anterior de desenvolvimento (registro 28/12/2026, não publicada)

- **Duas interfaces completas** (Beta cinematográfica e Minimalista) sobre a mesma API, seleção por usuário + padrão do servidor em Administração → Aparência, com `data-ui`/tokens `ui-*` e carregamento sob demanda do bundle da Beta.
- **Assistente de instalação novo**: modos rápido (4 etapas) e avançado (11 etapas), progresso em %, validação em tempo real, resumo editável e retomada por rascunho (sem senha persistida). Metadados externos e transcodificação seguem não implementados — o assistente informa.
- Apresentação "Nexora 0.2.0 Beta" com selo BETA e aviso de versão de desenvolvimento (login/wizard/Configurações/Sobre/admin); `versionName` na API; versão única sincronizada por `npm run version:sync`.
- Correções da auditoria: player (retry, legendas pós-retry, "Mais"/painel em telas estreitas, progresso serializado, próximo episódio pelo backend), uploads (polling em lote, até 500 itens, aviso de rede), diálogos, acessibilidade, busca (limite 200, Voltar na biblioteca), cache/otimismo, permissões do Content Manager; duas migrações aditivas (`ui_variant`, `default_accent_color`).
- Docker/Compose consolidados em um único `compose.yaml` com build local e `NEXORA_DATA_PATH` (removidos os 4 arquivos compose antigos e `Dockerfile.download`). **Não executado em Docker nesta fase.**

### v0.2.0-beta.2 — linha anterior (tag mantida; CI com falhas conhecidas; sucedida por `0.2.0-beta.3`)

- **Envio automático por prioridade de destino**: cartão → biblioteca aberta → padrão da conta → **Não classificados**; sem alternativa, Caixa de Entrada; o destino escolhido nunca é substituído em silêncio.
- **Biblioteca de sistema "Não classificados"**: única e protegida, criada no setup (ou sob primeira necessidade em instalação já configurada, nunca antes), compartilhada com Administrator e papéis que podem enviar.
- **Fim do limiar de importação**: `mode=auto` não exige `autoOrganize` nem confiança mínima (a 0.8 decide só o selo `MATCHED`/`NEEDS_REVIEW`); `identifyForImport` sempre dá obra própria sem agrupar por acaso.
- **Duplicados por conteúdo** (mesmo tamanho + SHA-256 na biblioteca) com política por conta: `REVIEW` (conflito na Caixa de Entrada) ou `SKIP` (descartado, "Já existe").
- **Movimentação lógica** (até 500 obras; nenhum arquivo é copiado/removido), **edição em lote** (ano/classificação/sinopse) e **exclusão de biblioteca com transferência prévia**.
- **Painel de transferências flutuante** (não modal, minimizável; 1–4 envios simultâneos, ajuste local no navegador), envio de **pasta por arraste**, rejeição antecipada de vazios/incompatíveis e **Configurações de envio** (biblioteca padrão, ocultar sistema vazia, política de duplicados).
- **Endurecimento de padrão de escuta**: API em `127.0.0.1` fora de contêiner e porta do Compose publicada só em loopback por padrão (`NEXORA_BIND_ADDRESS`); scripts de **ambientes isolados** (perfil Compose limpo e lançador local por perfil; cookies separam por host, não por porta; sem apagar dados).
- Migração aditiva `20270101000000_system_library_preferences`; E2E ampliado para 19 cenários + 2 opt-in (servidor extra limpo, nunca o de avaliação) e contas sorteadas por execução. **Resultados de execução desta árvore: registrados em `TASKS.md`.** A CI da tag `v0.2.0-beta.2` ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)) passou em testes/integração e auditoria, mas o build da imagem falhou na compilação web e o cenário 18 (menu com botão direito) falhou no Linux.

### v0.2.0-beta.3 — linha anterior (histórico datado de 28/12/2026; pré-release privada com código-fonte e imagem Docker privada + imagem em pacote privado; sem deploy; sucedida por `0.2.5`)

- Árvore que sucede a `0.2.0-beta.2` (tag mantida como histórico, sem pré-release); commit `395915a` na `main` privada, tag `v0.2.0-beta.3` e pré-release publicada ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets binários, editada para referir a imagem e o run).
- Com autorização explícita, a imagem da beta.3 foi publicada no pacote **privado** do GHCR do projeto (tags `v0.2.0-beta.3`/`latest`) pelo workflow manual `publish-ghcr-current.yml` (build, inspeção, stack de teste, publicação; [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)) e, no mesmo dia, em cópia no pacote público (run 52367134349); o pacote histórico da 0.1 segue inalterado; o Compose oficial da tag mantém o build local, e há caminho documentado com a imagem pronta (`latest`, Update do Dockge).
- Validação local (registro em `TASKS.md`): lint/typecheck/build sem erros, **362 unitários** (shared 22, media 59, API 133, worker 11, web 100, scripts 37), integração real **186 verificações, 0 falhas**, E2E Chromium **21/21 em perfis novos**. A CI passou em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)); a stack de teste do run de publicação rodou no runner Linux — subir a stack **no host do usuário** e o upgrade real com dados da 0.1 seguem sem teste.

### 0.2.7 — linha atual (TVmaze sem chave; episódios soltos; painel Metadados; sem migração nova)

- **TVmaze para séries sem chave** (consentimento próprio, separado do TMDB; busca automática + lote incluindo Não classificados; um provedor por obra; remakes por ano/estreia; textos podem vir em inglês; atribuição CC BY-SA sempre visível), **episódios soltos** (juntar "filmes" à série; seleção manual, sem pré-seleção/desfazer automático, ambíguas excluídas) e painel unificado **Administração → Metadados**. Release de referência: [v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7); imagem `ghcr.io/abacaximoon/nexora:v0.2.7`/`:latest` (linux/amd64). Validação inicial registrada em `TASKS.md`; provedores contra os serviços reais e servidor do usuário: não validados.

### 0.2.6 — linha anterior, histórico (publicada em 29/12/2026: release `v0.2.6` + imagens GHCR `v0.2.6`/`:latest` no pacote público; CI verde no envio; sem deploy)

- **TMDB com credencial pessoal**: painel Administração → TMDB (`settings.manage`) para salvar token de leitura v4/chave v3 (a API nunca devolve o valor; cifrado AES-256-GCM no banco com chave local `tmdb.key` em `NEXORA_CONFIG_DIR`, ou via `NEXORA_TMDB_CREDENTIAL` — origem env não editável pelo painel), **consentimento explícito** obrigatório para qualquer envio (`ready = configured && consent`), `autoEnrich` para novos envios (exige consentimento) e **reprocessamento em lote** (inclui "Não classificados"; sem `refresh` só tenta não vinculados; progresso via `activeJob`), além de **buscar/vincular/atualizar/desvincular por obra** (série↔`tv`, filme↔`movie`; desvincular restaura valores anteriores; `lockedFields` nunca sobrescritos).
- **Conteúdo novo**: `rating` da comunidade (0–10 + votos), `cast` (ator/diretor/roteirista com foto), pôster por temporada, títulos/descrições de temporada/episódio quando existirem; dados no `GET /api/media/:id` via `tmdb.status` (`NONE/PENDING/MATCHED/AMBIGUOUS/NOT_FOUND/UNLINKED`).
- **Privacidade e rede**: envia ao TMDB **somente título, ano e identificadores das obras** (nunca caminhos, usuários ou vídeos); hosts fixos `api.themoviedb.org`/`image.tmdb.org`; navegador não contata o TMDB (imagens cacheadas em `NEXORA_CACHE_DIR/tmdb`, prévias em `tmdb-preview` com expiração de 7 dias e servidas por rotas autenticadas); jobs `METADATA` na fila da própria API; rate limits locais + erros mapeados (`TMDB_AUTH_FAILED`/`TMDB_UNAVAILABLE`/`TMDB_RATE_LIMITED`); auditoria `tmdb.*`. **Atribuição oficial**: aviso em inglês ipsis litteris + logo empacotado localmente (`tmdb-logo.svg`, sem fetch em runtime) com link, menor que a marca Nexora, em Sobre/Créditos.
- **Banco**: migração aditiva `20270102000000_person_external_id` (`Person.externalId` nullable + índice único) — aplicada pela API na subida; upgrade de 0.2.x sem perda registrada em migração.
- **Validação registrada (29/12/2026)**: **CI do envio: verde** — run [52452394806](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52452394806): **integração 296/0 com TMDB simulado (loopback)** (inclui série de 2005 em Não classificados e remake com troca manual), **19 E2E**, auditoria de produção sem críticas (4 altos, 3 moderados; completo não bloqueante: 2/6/4). **Local: 579 testes + 1 ignorado** (symlink Windows; 22+66+220+65+157+49), lint 0/0, typecheck/build saída 0, Vite aviso > 500 kB — principal **869,73 kB**; **E2E 19+2+1 (TMDB)**. **Publicação da imagem**: run [52453243396](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52453243396) Success (inspeção, smoke, stack isolada); digest igual `v0.2.6`/`latest` (`sha256:6e7abb…32d4b`). Avaliação **`avaliacao-v026-02`** (`http://127.0.0.13:8597/setup`; `ok`/`0.2.6`, `needsSetup`/`skipAvailable` `true`, `MINIMAL`, tabelas zeradas; Chromium conferiu botão **sem clicar**; `avaliacao-v026-01` preservada). **Não testado com credencial/serviço TMDB real nem no servidor do usuário.** Migração 0.2.5→0.2.6 testada em banco sintético isolado (registros preservados); rollback após `METADATA` não é simples (filas separadas).

### 0.2.5 — linha anterior (publicada em 29/12/2026: release `v0.2.5` + imagem no GHCR público `ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest`; CI verde no envio — run 52439880882; sem deploy; sucedida por `0.2.6`)

- **Miniaturas/capas reais geradas do próprio vídeo** (FFmpeg): job `THUMBNAIL` com prioridade baixa na fila, quadro pseudoaleatório determinístico (15–80% da duração, seed por item, fallback 5 s, nova tentativa em 0 s se a extração falhar), presets 640×360 (still), 1280×720 (fundo) e 480×720 (pôster em recorte central). Enfileirado em upload importado, commit da Caixa de Entrada e Escanear (novo/alterado + backfill do acervo antigo, recriação de cache apagado); falha real suspende o backfill automático por 24 h; limpeza horária remove órfãs próprias com mais de 1 h. Cache em `NEXORA_CACHE_DIR` (`data/cache` em dev; `/cache` no Docker) e rota autenticada `GET /api/artwork/:id` (JPEG, `Cache-Control` imutável, 404 sem vazar caminhos). **Sem migração nova** (reusa `Artwork`/`JobType.THUMBNAIL`).
- **Interface unificada na rodada final — Beta = Minimalista:** as duas opções (`uiVariant` `MINIMAL|BETA`, persistidas por conta e no padrão do servidor) renderizam **o mesmo desenho** — o **da Beta 3** por `features/minimal/*` + `styles/minimal.css`: menu lateral **fixável** ("Fixar/Desafixar menu"), **"Buscar no acervo"**, **"Olá, {nome}"**, faixa **"Destaques"** rotativa (pausável) e **primeiro acesso** guiado. O `HomeRoute` re-exporta o `MinimalHome` (sem `lazy()`), `usePreferences` grava **sempre `data-ui='minimal'`**, e o `VariantPicker` mostra **descrição e prévia idênticas** ("Menu lateral, destaque rotativo, brilho suave e cantos amplos.") — só nome/marcação mudam. **Removidos na rodada 07:** `features/beta/*` (catálogo editorial "Acervo de"/"Na capa"/"Na fila", menu horizontal), `beta.css`, tokens `[data-ui='beta']` e a fonte **Bricolage Grotesque** (desinstalada). Nota de história da própria 0.2.5 (estágios **revertidos/descartados**, nenhum é o estado atual): redesign "sala de projeção" com `Newsreader`; unificação Beta=Minimalista clássica; Minimalista Beta 3 + Beta catálogo editorial (avaliações 04/06 — a 06 confirmada por 41/41 arquivos compilados idênticos à 04); "sala de cinema editorial" (tela cheia, menu recolhido, "Seu cinema", `Italiana`/`Cormorant Garamond`, rodada 05 — todas as fontes desinstaladas). Mantidos: **polling limitado enquanto faltam artes** (2,5 s; até 8/12 tentativas) e **resumo dos jobs de miniatura**.
- **"Pular configuração (modo de teste)" no assistente** (função **só para desenvolvimento/testes**): gateada por `NEXORA_SETUP_SKIP` (padrão `true` fora de produção, `false` em produção — o Compose repassa `${NEXORA_SETUP_SKIP:-false}`; `.env.example` traz comentada com aviso "Nunca habilite em servidor exposto"). `GET /api/setup/status` devolve `skipAvailable`; `POST /api/setup/skip` (sem corpo, público durante o setup, mesmo rate limit 20/10 min e validação de `Origin`) cria sob a **trava `pg_advisory_xact_lock('nexora.setup')`** um admin de testes (`admin@nexora.local` + senha aleatória forte exibida **uma única vez**, só o hash argon2 fica no banco), as configurações padrão (`setup.completed` com `skipped: true`), a biblioteca **Não classificados**, sessão e auditoria `setup.skipped`. Erros 403 (desligado)/409 (já configurado)/429. A UI mostra o botão só com `skipAvailable && needsSetup` e abre a tela "Conta de teste criada" (credenciais somente leitura, copiar, "Entrar no Nexora"); uma trava `setupHold` segura o assistente para o usuário ver a senha. **Risco conhecido:** habilitar o skip num servidor exposto deixa qualquer visitante criar um administrador.
- Validação local (registro em `TASKS.md`): **lint 0/0, typecheck e build com saída 0, diff e `version.mjs --check` OK, 473 testes unitários** nesta rodada; o **E2E ficou 19+2** (spec principal 19/19 + 2 opt-in verificados), com o cenário 9 **"Minimalista e Beta com o mesmo desenho, preferências por conta e do servidor"** (identidade visual + persistência das preferências; larguras **360/768/1200/1440**) e **32/36 capturas idênticas** entre as duas opções (4 diferem só pela opção marcada; catálogos vazios simulados); o **"pular configuração" foi conferido em teste** à parte. A **integração e o Docker não foram reexecutados nesta rodada** — o registro anterior permanece datado em `TASKS.md` (integração **221/0** com 17 checagens do skip). Chunk: build da avaliação serve `index-DcOnlUmb.js` (sem tamanho reafixado nesta rodada; aviso do Vite > 500 kB mantido; sem chunk sob demanda da Beta). Ambiente de avaliação **novo**: **`avaliacao-v025-07`** (`http://127.0.0.11:8595/setup`, API 8595, PostgreSQL 61705, Redis 61706; saúde `ok`, versão `0.2.5`, `needsSetup: true`, `skipAvailable: true`, padrão `MINIMAL`, `User`/`Library`/`MediaItem`/`Session` zerados; **Chromium confirmou boas-vindas e o botão, não clicado**); a avaliação **`avaliacao-v025-06` permanece preservada** (não a declaramos parada), bem como `v025-05`/`v025-04`/`v025-03`; os antigos `v025-01`/`v025-02` seguem parados com dados preservados; Beta 3 intocada. **Limites:** interface única na prática e pré-1.0 (pode mudar); a conferência visual usou catálogos vazios simulados e vídeos sintéticos; skip é só para teste local; sem Docker/Compose real neste host (a CI do envio builda a imagem sem publicar e não a executa em host real), HDR/Firefox/Safari/aparelho/leitor de tela/zoom 200% não testados; provedores externos seguem pendentes.

## v0.3.0 — Upload avançado — Parcial

Entregue:

- Upload **retomável** completo (64 MiB por bloco no cliente, pausa/continuação/cancelamento/reprocessamento, retomada de offset via HEAD, lock por upload, 409/411/413/423/507 tratados; retomada após F5 continua a **mesma** sessão ao reselecionar o mesmo arquivo, sem duplicar).
- Seleção de arquivos e **painel de transferências** persistente com velocidade, tempo estimado e histórico por usuário; flutuante e não modal na beta.2, com limite de envios simultâneos ajustável no navegador (1–4).
- **Destino automático de envio** por prioridade (cartão → biblioteca aberta → padrão → Não classificados) com destino explícito nunca substituído e preparação/recusa de espaço antes do envio (beta.2).
- **Política de duplicados** por conta (`REVIEW`/`SKIP`) verificada por conteúdo (mesmo tamanho + SHA-256) com a biblioteca travada; conflito marcado na Inbox e sobrevivendo a reprocessamentos; `SKIP` remove apenas o temporário do próprio envio após commit (beta.2).
- **Envio de pasta inteira** por arraste nativo (percorre subdiretórios) e pelo botão "Enviar pasta"; vazios e formatos não suportados são recusados com aviso antes de enviar (beta.2).
- **Caixa de Entrada**: pré-visualização (Range), edição da sugestão, reprocessar, commit (organizar, manter nome, versão, importação no lugar), ignorar/restaurar (lixeira lógica), flags `canEdit/canDecide/canRestore`.
- Organização automática na importação (hardlink atômico/cópia+renomeação) com duplicata por checksum SHA-256 direcionada à Inbox; na beta.2 a importação automática **não depende mais de limiar de confiança**.

Pendente/parcial:

- **Parcial** — duplicados: detecção por checksum **exato** (mesmo tamanho + SHA-256); fingerprint de conteúdo parcial fica pendente; a UI de conflitos na Inbox e o estado "Possível duplicata" no painel existem desde a beta.2.
- **Parcial** — retomada após F5 exige reselecionar o arquivo no navegador (estado tus no servidor persiste; a sessão retomada é a mesma).
- **Parcial** — editor em massa: desde a beta.2 há seleção múltipla (Shift), **movimentação entre bibliotecas** e **edição em lote** de ano/classificação/sinopse (até 500 obras por operação); outras edições em massa seguem pendentes.
- **Pendente** — limite de velocidade de upload no servidor.

## v0.4.0 — Organização e metadados — Parcial

Entregue adiantado: identificação automática por nome/pasta, **edição manual de metadados** (título, ano, sinopse, classificação, gêneros, `lockedFields` resistentes a re-scan), correção de episódio, dados técnicos via **FFprobe** e **scan** que mantém decisões do usuário. **Entregue na 0.2.5: geração de pôsteres/miniaturas** — o worker extrai quadros dos próprios vídeos com FFmpeg (job `THUMBNAIL`; still 640×360, fundo 1280×720, pôster 480×720 em recorte central) e a rota autenticada `/api/artwork/:id` serve as artes do cache; hoje a arte local existe para o acervo processado/escaneado desde a 0.2.5 (acervo antigo ganha imagens ao Escanear), com fallback de inicial do título apenas enquanto a arte não foi gerada.

Pendente:

- Provedores externos de metadados: **TMDB entregue na 0.2.6** (credencial pessoal + consentimento explícito; busca/vínculo por obra, enriquecimento automático de novos envios e reprocessamento em lote; rating/elenco/capas cacheados no servidor; atribuição oficial com logo local; coberto por integração com **TMDB simulado** — nunca com credencial real) e **TVmaze entregue na 0.2.7** (séries, **sem chave**, consentimento próprio separado; lote inclui Não classificados; remakes por ano/estreia; atribuição **CC BY-SA 4.0** sempre visível; simulado na integração/E2E e **2 cenários opcionais executados contra a API real, passando**). **AniList** para anime segue pendente.
- Coleções do usuário e **multi-versão na UI** (modelo de dados já suporta versões; falta gestão).
- Busca interativa de correspondência: **parcial (0.2.6)** — diálogo "Procurar no TMDB → vincular/corrigir/desvincular" na página da obra; integração desse fluxo na Caixa de Entrada segue pendente.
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

Entregue (registro datado de 28/12/2026, árvore 0.2.0-beta.1): suítes reais — unitários (**~218 passando + 1 skip**: shared 17, media 50+1 skip, api 78, worker 1, web 62, scripts 10), integração fim-a-fim (**154 verificações, 0 falhas**, incluindo upgrade desde a migração inicial e `migrate diff` sem diferença) e E2E Playwright **11/11 em duas execuções** (desktop + celular emulado, Chromium); **lint 0 erros/0 avisos**; typecheck limpo; build do web com chunk principal ~818 kB (aviso do Vite > 500 kB; `hls.js` ~597 kB só sob demanda). Persistência verificada após reinício (linha 0.1) e servidor recriado do zero na segunda execução de E2E. CI escrita (`ci.yml`: quality, e2e, docker validando o compose único sem push, audit), validada estaticamente com actionlint 1.7.12 e **executada com sucesso em 28/12/2026 na linha 0.1** (run 52238077854, commit `5dac6e1`/tag `v0.1.0`); a `0.2.0-beta.1` não chegou a rodar na CI (sem push na época). Na **beta.2** as suítes foram ampliadas (unitários por área nova, E2E com 19 cenários + 2 opt-in em servidor isolado, contas sorteadas), e sua CI, na tag `v0.2.0-beta.2`, passou em testes/integração e auditoria mas falhou no build da imagem e no cenário 18 ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)); resultados de execução local em `TASKS.md`. Na **beta.3** a CI passou em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)). Na **`0.2.5`** as suítes seguem verdes na árvore final (28/12/2026): lint 0 erros/0 avisos, typecheck/build com saída 0, **473 unitários** e **E2E 19+2** na rodada mais recente — incluindo o cenário 9 da interface unificada ("Minimalista e Beta com o mesmo desenho, preferências por conta e do servidor") verificado nas larguras 360/768/1200/1440, com 32/36 capturas idênticas entre as opções (4 diferem só pela marcação); a tentativa "sala de cinema editorial" (rodada 05) foi **descartada**, o catálogo editorial da Beta e a fonte Bricolage foram **removidos na rodada 07** (Beta = Minimalista, desenho da Beta 3); a integração (**221/0**, com o skip) é registro da medição imediatamente anterior, **não reexecutada nesta rodada**. Tudo validado localmente; na versão enviada ao GitHub a CI passou (run 52439880882, commit `536486f`, com integração 221/0, E2E 19 e build da imagem sem publicar).

Pendente:

- **Validar a stack em Docker/Linux no ambiente real** (subida com o `compose.yaml` único, entrypoint/PUID/PGID em runtime, healthchecks, SIGTERM, montagens `:ro`, hardlink cross-volume real e upgrade 0.1→0.2 sobre volume antigo) — o build de imagem validado na CI (28/12/2026) refere-se aos arquivos **da linha 0.1**; o compose consolidado da 0.2 nunca foi construído/subido; execução e instalação (Dockge/Proxmox) a cargo do usuário.
- Auditoria de acessibilidade/teclado além do coberto no E2E; compatibilidade multi-navegador; simulações de migração em produção real e upgrade entre versões publicadas.

## v1.0.0 — Primeira versão estável — Pendente

- Apps nativos/clientes de TV sobre a API documentada.
- Publicação versionada: os workflows antigos (`publish-ghcr.yml`, `publish-download-image.yml`, dispatch manual com `confirm`) seguem travados na `v0.1.0` como histórico — **estrearam em 28/12/2026 publicando `v0.1.0` como pacote privado** (run 52238662305); desde a beta.3 há também o `publish-ghcr-current.yml` (main + `confirm` + tag SemVer ≥ 0.2 + CI verde), que publicou a imagem da `0.2.0-beta.3` no pacote **privado** do GHCR do projeto (run 52363117144). Em 29/12/2026 a `v0.2.5` virou a **primeira release pública do projeto** (notas na própria release) **e a imagem foi publicada no pacote público do GHCR** (`ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest`, run 52443560893, com stack isolada validada no runner); semver pleno e publicações futuras de imagens seguem pendentes (exigem autorização).
- Multi-instância (locks compartilhados fora da memória), endurecimento (Swagger autenticado, se decidido), observabilidade.
- **Critérios de promoção para estável:** todas as fases v0.x com aceitação verificada, incl. CI verde na versão alvo (verde na `0.2.0-beta.3`, run 52357405215; na linha 0.1, verde em 28/12/2026) e validação da stack em Docker/Linux; E2E multi-navegador; política de **licença definida e publicada** (hoje inexistente); janela de bugfix sem regressão crítica; procedimento de upgrade testado.

## Fora das fases de vídeo (versões futuras, conforme briefing)

Músicas e fotos ficam explicitamente **depois** do ciclo de vídeo (não pertencem a v0.x/v1.0).

## Nota de honestidade

A versão nos `package.json` é **`0.2.7`** (apresentada como "Nexora 0.2.7"): release de referência [v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7) e imagem `ghcr.io/abacaximoon/nexora:v0.2.7`/`:latest` (linux/amd64); validação inicial registrada em `TASKS.md`. A linha anterior, **`0.2.6`** (histórico), foi publicada em 29/12/2026: release [v0.2.6](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.6) (tag `e322131`) e imagens `ghcr.io/abacaximoon/nexora:v0.2.6`/`:latest` no GHCR público (digest verificado `sha256:6e7abb…32d4b`; publicação run 52453243396 — inspeção/smoke/stack isolada no runner; CI verde — run 52452394806: integração 296/0 com TMDB simulado, 19 E2E; registros datados em `TASKS.md`). A linha anterior, **`0.2.5`**, foi **publicada em 29/12/2026 como release pública** (código: tag `v0.2.5` = `ba0e9ac`; **CI verde no envio** — run 52439880882, commit `536486f`; **imagem no GHCR público** — `ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest`, run 52443560893, mesma imagem validada em stack isolada no runner; leitura anônima confirmada; sem deploy), com ambiente de avaliação limpo registrado em `TASKS.md`. Registro histórico datado: a linha `0.2.0-beta.3`, foi **entregue e publicada** como pré-release privada de **código-fonte** (commit `395915a` na `main`, tag `v0.2.0-beta.3`, [release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3) sem assets binários, editada para referir a imagem e o run; sem deploy), com CI verde em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)) e imagem publicada com autorização no pacote privado do GHCR do projeto (run 52363117144) e, no mesmo dia, em cópia no pacote público (run 52367134349). No repositório mantém-se a tag histórica `v0.2.0-beta.2`, sem pré-release, cuja CI passou em testes/integração e auditoria mas falhou no build da imagem (compilação web) e no cenário E2E 18 no Linux ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)). A `v0.2.5` é a primeira release pública **com imagem pública**; o pacote histórico da 0.1 segue separado. Registro histórico da linha anterior: em 28/12/2026 a `0.1.0` recebeu a tag `v0.1.0` e uma **imagem privada** no GHCR, sem release pública nem anúncio de estabilidade. Itens **Entregue** têm código + testes registrados onde a data é indicada (execuções locais de 28/12/2026 nas árvores 0.1/0.2.0-beta.1/0.2.5; resultados da beta.2 e beta.3 em `TASKS.md`); a subida real da stack em Docker/Linux no **seu** host e o upgrade com dados da 0.1 seguem pendentes — a cargo do usuário (a CI verde da 0.2.5 compila a imagem e, na publicação, camadas/smoke/stack isolada API/worker/SPA rodaram **no runner** na 0.2.5 e na época da beta.3; nada disso foi executado em ambiente real do usuário aqui).
