# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/), aderente a [SemVer](https://semver.org/lang/pt-BR/) nas publicações de versão (linha 0.2 pré-1.0).

## [0.4.0] - 2027-01-01

Licença, Docker num contêiner só, cópia de segurança e HTTPS testados numa máquina de verdade. Reúne o que está nas seções das duas betas abaixo, que não foram publicadas.

### Corrigido

- Uma recuperação do banco que falhasse no meio, depois de uma queda, podia fazer o contêiner recusar o próprio banco nas partidas seguintes.

### Atenção ao atualizar

- A instalação passa de quatro serviços para um contêiner: **pare a stack antiga antes** e faça uma cópia. Veja [docs/DOCKER.md](docs/DOCKER.md#vindo-da-instalação-com-4-serviços).

### Limitação conhecida

- Se o PostgreSQL da instalação antiga for ligado exatamente durante a partida da nova, os dois podem abrir o mesmo banco. Não deixe as duas stacks ligadas.

## [0.4.0-beta.2] - não publicada

### Alterado

- A instalação passa a ser **um contêiner só**, com PostgreSQL e Redis dentro, sem senhas para definir. O `compose.yaml` caiu para um serviço.
- `compose.dockge.yaml` novo, para usar a imagem pronta.

### Corrigido

- A tela "Algo deu errado: Sessão ausente" quando a sessão caía logo depois de entrar. Agora o app volta para o login.
- Quem usava HTTPS e voltava ao HTTP não conseguia entrar: o cookie antigo impedia o novo. Cada protocolo passa a ter o seu, sem derrubar quem já está conectado.
- O login avisa quando o navegador não guarda a sessão.
- Duas quedas de energia seguidas podiam fazer o contêiner único recusar o próprio banco em toda partida, inclusive se a segunda caísse no instante em que o PostgreSQL subia.
- O contêiner único volta a ter as proteções da 0.3.0: permissões mínimas, limite de memória e de processos e rotação de log.
- Publicar uma beta não troca mais a imagem `latest`, e o `compose.dockge.yaml` usa uma versão fixa.
- O botão da porta no Dockge abria `http://0.0.0.0:8585`. O `compose.dockge.yaml` deixa de informar o endereço (e de ler `NEXORA_BIND_ADDRESS`).
- O Docker agora espera 90 s pela parada, mais que o tempo que o supervisor pode levar para desligar tudo.

### Atenção ao atualizar

- `NEXORA_MEMORY_LIMIT` agora vale para o contêiner inteiro, com o banco (padrão `4g`).
- O `compose.dockge.yaml` usa pastas diferentes das do `compose.yaml`: veja [a tabela](docs/DOCKER.md#dockge-com-a-imagem-pronta) antes de trocar um pelo outro.
- Sem migração de banco, e os mesmos volumes. **Pare a stack antiga antes** de trocar o compose: veja [docs/DOCKER.md](docs/DOCKER.md#vindo-da-instalação-com-4-serviços).

## [0.4.0-beta.1] - não publicada

Licença, cópia de segurança e testes de instalação, atualização e HTTPS numa máquina com Docker.

### Adicionado

- Licença GNU AGPL 3.0, com link para o código-fonte em Configurações, dentro de Sobre.
- `scripts/backup.sh` e `scripts/restore.sh` para copiar e restaurar instalações com Docker.

### Atenção ao atualizar

- Sem migração de banco nova. Faça uma cópia antes mesmo assim.

## [0.3.0] - 2026-12-30

Novo visual, contas mais seguras e instalação pronta para a rede local.

### Atenção ao atualizar

- **O Docker passa a atender a rede local por padrão.** Quem não definia `NEXORA_BIND_ADDRESS` tinha acesso só na própria máquina; para manter assim, ponha `NEXORA_BIND_ADDRESS=127.0.0.1` no `.env`.
- **O Swagger deixa de ser público em produção.** Para ligar: `NEXORA_API_DOCS=true`.
- Os contêineres do Nexora passam a ter limite de 2 GB de memória cada um (`NEXORA_MEMORY_LIMIT`).
- A migração `20270104000000_v030_defaults` só muda a cor padrão e a descrição do papel Kids.

### Adicionado

- Em Configurações, cada pessoa troca a própria senha, vê os aparelhos conectados e os desconecta (`POST /api/auth/password`, `GET` e `DELETE /api/auth/sessions`).
- Código de configuração: servidores abertos à rede pedem, no primeiro acesso, o código escrito no log (`NEXORA_SETUP_CODE`, `POST /api/setup/code`).
- Botão para baixar o arquivo original (`GET /api/stream/files/:fileId/download`). A permissão "Baixar mídia" existia, mas nada a usava.
- Limite diário de envio por pessoa (`NEXORA_USER_DAILY_UPLOAD_BYTES`, 500 GiB; não vale para administradores).
- HTTPS opcional na rede local com `compose.https.yaml`.
- Política de conteúdo (CSP) em todas as páginas.

### Alterado

- Visual refeito: fundo neutro, uma só cor de destaque sólida, cantos discretos e a fonte Archivo. Saem gradientes, brilhos, desfoques, animações de entrada e a marca antiga.
- Cinco cores de destaque novas. Escolhas antigas são convertidas para a mais próxima, sem mudar o banco.
- O início mostra a obra em andamento e quanto falta, no lugar da saudação e do carrossel automático.
- A visão geral da administração começa pelo que precisa de atenção. Recursos que não existem deixaram de aparecer como "indisponíveis".
- Os avisos ficam no centro, abaixo, e não cobrem mais botões nem as transferências.
- O papel Kids agora avisa que não filtra por classificação indicativa.

### Corrigido

- Errar de propósito a senha de alguém não deixa mais o dono da conta de fora.
- A rota pública de status não mostra mais CPU e memória depois da configuração.
- Textos como "1 temporada(s)" e "1 canais".
- `semver` e `effect` atualizados: a auditoria de produção cai de 7 para 5 alertas.

### Removido

- A escolha entre as interfaces Minimalista e Beta, que eram idênticas. A API ainda aceita `uiVariant`.

## [0.2.8] - 2026-12-29 — Motor de metadados multi-provedor sem chave (AniList, Jikan, Kitsu, Wikidata/Wikipédia), animes e miniaturas representativas

**Não publicada**: sem push, sem release no GitHub, sem imagem no GHCR — a `ghcr.io/abacaximoon/nexora:v0.2.8` **não existe**; esta árvore vive só no ambiente local. Instalação: `compose.yaml` desta árvore com **build local** (`nexora:0.2.8`); `versionName` **Nexora 0.2.8** sincronizado (raiz, workspaces, lockfile, Compose). **Migração aditiva** `20270103000000_metadata_engine` (nada é apagado; downgrade não é seguro após usar o motor — ver limites abaixo). As seções anteriores permanecem como histórico datado.

### Adicionado

- **Motor de metadados multi-provedor sem chave** (`apps/api/src/metadata/`): quatro provedores públicos, **sem cadastro, chave, `.env` ou configuração pós-Docker** — só uma autorização única no assistente. **AniList** (animes: capa, banner, títulos romaji/inglês/nativo/sinônimos, sinopse, gêneros, estúdios, nota média, status, relações, trailer, próximo episódio e imagens de episódios via `streamingEpisodes` quando existem); **Jikan/MyAnimeList** (animes: títulos, sinopse, nota, relações, episódios com filler/recap e nota de episódio 1–5 convertida para 0–10); **Kitsu** (animes: títulos, sinopse, capa/banner, nota, estúdios, episódios com thumbnail — até 200 episódios por busca); **Wikidata + Wikipédia** (filmes e séries em geral: títulos pt/en, resumo da Wikipédia pt (ou en), ano/datas, duração, gêneros, países, direção, elenco (até 12), produtores, produtoras, emissora, ids IMDb/TMDB, pôster da Wikipédia, status de série; **sem nota**).
- **Autorização/privacidade**: novo passo obrigatório do assistente **"Identificação automática de mídias"** com "Permitir identificação automática" / "Continuar sem compartilhar" (**sem pré-seleção**), listando provedores e o que recebem; mudável depois em **Administração → Metadados e provedores**. Envio restrito a **título, ano, temporada/episódio/ids** — nunca arquivos, trechos, caminhos, credenciais ou dados pessoais; **sem consentimento nenhuma consulta sai** (409 `METADATA_CONSENT_REQUIRED`). Hosts fixos por provedor, allowlist de imagens, limite de requisições por provedor, 429 com `Retry-After`/`X-RateLimit-Reset` e backoff, deduplicação e **cache persistente em banco** (`MetadataCacheEntry`) com reserva offline. Atribuição por provedor exibida junto dos dados (AniList; MyAnimeList via Jikan; Kitsu; Wikidata/Wikipédia com CC0/CC BY-SA 4.0 — observação: **pôsteres da Wikipédia podem ser imagens não livres**).
- **Identificação automática** ao adicionar (upload/arrastar/scan/Inbox) quando consentimento + "identificação automática" estão ligados: filmes e séries vão ao **Wikidata + Wikipédia**; animes (biblioteca ANIME, dica `animeHint` no nome do arquivo, vínculo de anime) vão à **prioridade de animes** (padrão AniList → Jikan → Kitsu, com até 2 provedores de suporte para campos vazios e imagens de episódios). **Coexistência com TMDB/TVmaze legados**: o automático do motor pula obras com linha TMDB/TVmaze `PENDING` ou `MATCHED`; escolha manual pelo motor continua permitida. Nunca sobrescreve campos travados/edições manuais; auto/refresh só preenchem vazios; ambiguidade/baixa confiança **nunca é decidida sozinha** (`AMBIGUOUS` + sugestões). `unlink` restaura valores anteriores; `restore` restaura snapshots do histórico.
- **Animes**: cadeia por relações PREQUEL/SEQUEL (TV/TV_SHORT/ONA, até 12 entradas), temporadas locais mapeadas 1..N e numeração absoluta por offsets; opção **"Agrupar temporadas"** (padrão) × **"Separar em obras independentes"**, por configuração e por obra; OVAs/ONAs/especiais/filmes e side stories ficam como **relacionados** (não viram temporadas); fillers/recaps quando o provedor informa (Jikan); data de exibição/nota de episódio quando disponíveis; **não cria temporadas/episódios sem arquivo**.
- **Prioridade de imagens de episódios**: 1) imagem oficial do provedor primário; 2) provedor secundário/suporte; 3) imagem local associada; 4) **miniatura FFmpeg do próprio vídeo**; 5) fundo da série (reserva visual na interface). Capas/fundos: pôster e banner dos provedores (**logotipo não é fornecido** por nenhum provedor sem chave).
- **Miniaturas FFmpeg inteligentes** (`packages/media/src/thumbnails.ts` → `extractRepresentativeThumbnail`): **6 candidatos** entre 8% e 88% da duração (vídeos < 20 s: 10–90%), fora de abertura/créditos; análise em cinza **320×180**, um candidato por vez, `-threads 1`; rejeita quadro quase preto (brilho < 18), chapado (contraste < 8), sem nitidez (variância do Laplaciano < 20) e créditos sobre preto (até 75% de pixels escuros); nota = 0,6 nitidez (log) + 0,3 contraste + 0,1 brilho; fallback em cascata (próximo candidato → tempo antigo determinístico → 0 s); continua em job `THUMBNAIL` de prioridade baixa; regeneração manual por obra/episódio (`POST /api/media/:id/thumbnails/regenerate`).
- **"Corrigir identificação"** no menu de cada mídia e na página da obra: situação/sugestões para confirmar, busca manual (título/ano/ignorar ano/provedor), escolher resultado, agrupar × separar, atualizar imagens, **remover imagem de provedor** (cai para a reserva local), regenerar miniatura, **histórico com restaurar** e desvincular; polling enquanto `PENDING`.
- **Administração → Metadados e provedores** (rota `admin/metadata`, `settings.manage`): autorização; tabela de configurações (Identificação automática conforme autorização; Idioma principal **pt-BR**; Idioma alternativo **en**; Buscar imagens de episódios; Gerar miniaturas locais; Buscar pôsteres; Buscar banners; Atualizar metadados automaticamente; Preservar alterações manuais; Cache persistente; Processamentos simultâneos **Automático** e limitado ou **1–4**; Agrupar temporadas de animes); provedores ativos e **ordem de prioridade por tipo**; **Testar conexão**; **Identificar acervo novamente** / **Atualizar vinculados** (lote com progresso); painel com provedores disponíveis/indisponíveis, última sincronização, identificadas, pendentes, sem correspondência, imagens ausentes, progresso das pesquisas, espaço do cache (banco + imagens) e erros de sincronização. **Cards legados TVmaze/TMDB preservados abaixo.**
- **Backend/fila**: fila própria **`nexora-metadata-engine`** consumida pela API (o worker não a consome), jobs `METADATA` com `engine:'v2'` e provider do motor; dedupe próprio e sucessores; **manutenção horária** (republicar jobs, liberar `PENDING` órfão, expurgar cache >30 dias/>200 MB e prévias >7 dias, repor imagens apagadas do cache, atualização automática de vinculados com mais de 30 dias — até 10 por execução e nova tentativa só após 24 h); imagens em `cacheDir/<provedor>/<hash32>.jpg|png` servidas por `/api/artwork/:id` e prévias em `engine-preview/` por `/api/metadata/engine-preview/:provider/:file`. Rotas documentadas em `docs/API.md` (seção "Motor de metadados (0.2.8, sem chave)").
- **Parser de nomes** (`packages/shared/src/media-name.ts`): novos campos `resolution`, `source`, `videoCodec`, `audio[]`, `releaseGroup`, `edition`, `special` (OVA/OAD/ONA/SPECIAL/RECAP), `part`, `animeHint` e `original`; regras e testes novos em `packages/shared/test/media-metadata.test.ts` (41 casos).
- **Banco**: migração **aditiva** `20270103000000_metadata_engine` — enum `EpisodeSpecial`; `MediaItem.studios/countries`; `Episode.originalTitle/filler/recap/special/rating/ratingSource`; tabelas `MetadataField` (origem por campo; `originalValue`), `MetadataHistory` (snapshots para restaurar; mantém 20 por obra) e `MetadataCacheEntry` (cache HTTP persistente). Nenhuma coluna existente é apagada ou alterada.
- **Launcher local**: opção **`--lan`** (opt-in) para o ambiente de avaliação escutar em `0.0.0.0` (PostgreSQL/Redis continuam em loopback; padrão segue 127.x). `NEXORA_METADATA_TEST_URLS` só existe para testes fora de produção em loopback.

### Alterado

- Versão **0.2.8** sincronizada (package.json raiz/workspaces, lockfile, `compose.yaml`: imagem local `nexora:0.2.8` e `versionName` "Nexora 0.2.8"). **Nada foi publicado nesta rodada** — a via de instalação é o build local desta árvore.
- Assistente ganha o passo de autorização; Administração → Metadados passa a abrigar o painel **"Metadados e provedores"** (o legado TVmaze/TMDB continua abaixo, com credencial/consentimento próprios). `GET /api/media/:id` ganha `engine: EngineItemState`.

### Validação (2026-12-29)

- `npm run lint` **0 erros/0 avisos**; `npm run typecheck` saída 0; `npm test` **937 passando, 13 pulados, 0 falhas** (shared 86; media 79 com FFmpeg 9.1 real; api 436 + 12 pulados — os opt-in ao vivo `metadata-live-anime`/`metadata-live-wikidata` e `tvmaze-public`; worker 73; web 208; `scripts/*.test.mjs` 55 + 1 pulado por symlink no Windows); `node scripts/version.mjs --check` OK; `npm run build` OK (Vite mantém o aviso de chunk > 500 kB; principal **899,64 kB** / gzip 289,77 kB; `MetadataPage` em chunk separado de 27,11 kB).
- **Integração real** `node scripts/integration.mjs` (antes do bump): **412 OK / 0 FAIL**, sendo **47 OK** dos cenários do motor — PostgreSQL/Redis/FFmpeg/API/worker reais e **provedores simulados em loopback** (AniList, Kitsu, Jikan, Wikidata/Wikipédia, imagens sintéticas; falhas/429, offline/cache, lote, agrupamento, unlink/restore, privacidade). **E2E** Playwright (API/worker reais): **21/21** no spec principal (19 ajustados + 2 novos sem consentimento: página "Metadados e provedores" e abertura de "Corrigir identificação" pelo menu e pela obra) e **2/2** no fluxo rápido; `quick-setup` inalterado.
- **Sondas reais** (deste servidor): AniList (busca e detalhes de Attack on Titan 16498, One Piece 21, Frieren 154587; 30 req/min com `X-RateLimit-*`), Kitsu (Attack on Titan 7442 com 25 episódios e thumbnails; MAL 16498), Wikidata+Wikipédia (Cidade de Deus 2002, Bacurau 2019, Central do Brasil 1998, Breaking Bad, The Last of Us 2023, Duna) e TVmaze (legado). **Jikan NÃO foi validado ao vivo**: `api.jikan.moe` ficou inacessível por timeout nesta rede — implementado conforme a documentação v4, coberto só por fixtures simuladas. **TMDB contra serviço/credencial real continua não validado** (0.2.6/0.2.7). Integração/E2E do motor novo usam provedores simulados (declarado).
- Ambiente de avaliação limpo **`avaliacao-v028-01`** (criado depois dos testes, sem seed/E2E): **http://192.168.0.150:8602/setup** (rede local, bind `0.0.0.0` via `--lan`) e **http://127.0.0.1:8602/setup**; API 8602, PostgreSQL 61850 e Redis 61851 (loopback); `/api/health` `ok`/`0.2.8`; `/api/setup/status` `needsSetup:true`/`skipAvailable:true`, `versionName` "Nexora 0.2.8", padrão `MINIMAL`; banco somente leitura com tudo zerado (usuários, sessões, bibliotecas, obras, locais, ExternalMetadata/MetadataField/MetadataHistory/MetadataCacheEntry, jobs, auditoria, ServerSetting), 8 migrações aplicadas, pastas media/uploads/cache/config vazias; página `/setup` 200 pela LAN. Detalhe em `TASKS.md`; ambientes anteriores (`avaliacao-v027-02` etc.) preservados.

### Limites e downgrade

- **Downgrade não é seguro** após usar o motor: versões anteriores não conhecem as tabelas novas, a fila `nexora-metadata-engine` nem as pastas de arte `anilist/`, `kitsu/`, `jikan/`, `wikidata/` — reverter exige **restaurar backup consistente pré-upgrade em isolamento**. **Nada foi publicado** da 0.2.8 (sem tag/release/GHCR); `.github/workflows/publish-ghcr-current.yml` mantém default `v0.2.7` (não usar sem atualizar; publicação não autorizada nesta versão).
- **Jikan não validado ao vivo** (host inacessível daqui) e sujeito à disponibilidade do serviço público; **TMDB real não validado**; provedores sem chave **não fornecem logotipo nem coleções** (apenas obras relacionadas) e **trailers só no AniList**; textos de anime vêm **em inglês** (sem tradução automática; títulos/gêneros podem ficar em inglês/romaji); pôsteres da Wikipédia **podem ser não livres**; elenco do Wikidata **sem personagem/foto** e ordenado por notoriedade (direção sem teto); Kitsu com capas/elenco limitados (sem créditos/relações/próximo episódio; até 200 episódios por busca); AniList pode listar `streamingEpisodes` parciais (ex.: One Piece 69 de 1100+) ou ausentes — cai para Kitsu/FFmpeg; Jikan limita páginas de episódios por busca; **detecção de créditos do FFmpeg é heurística** (créditos sobre imagem texturizada e cenas noturnas legítimas podem escapar); atualização automática roda **até 10 obras/hora**, reavalia após 24 h e só para vínculos com >30 dias; com `concorrencia: 1` um lote longo segura correções manuais (mudança de concorrência só após reiniciar a API); `--lan` **sem TLS** e setup aberto até concluir (até lá qualquer aparelho da rede pode configurar ou usar "Pular configuração"); fluxo E2E com consentimento + provedores simulados (identificar/escolher/agrupar/restaurar em navegador) **não coberto**; Docker/Compose real e Linux **não executados** nesta rodada; `NEXORA_METADATA_TEST_URLS` e `--lan` são exceções/escopos à parte (teste local).

## [0.2.7] - 2026-12-29 — TVmaze para séries (sem chave), episódios soltos e painel unificado "Metadados"

Release: [v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7). Imagem de referência: `ghcr.io/abacaximoon/nexora:v0.2.7` (há também `:latest`), linux/amd64. Instalação: `compose.yaml` da tag (**build local**, imagem `nexora:0.2.7`) ou a imagem pública; `versionName` **Nexora 0.2.7** sincronizado. **Sem migração de banco nova.** As seções anteriores permanecem como histórico datado.

### Adicionado

- **Provedor TVmaze para séries — sem cadastro e sem chave** (`apps/api/src/tvmaze`): sinopses, capas, temporadas/episódios, rede/idioma e **avaliação** (média; **TVmaze não informa nº de votos → a UI esconde a contagem**). Somente **séries** (filmes nunca são enviados; fora disso, 400 `TVMAZE_SERIES_ONLY`). **Consentimento próprio, separado do TMDB** (`ready = consent`, sem credencial a gateá-lo); em **instalação nova e em upgrade vem desligado**; ao ativar, a busca de séries novas liga junto (`PATCH {consent:true, autoEnrich:true}`; automático sem consentimento → 400 `TVMAZE_CONSENT_REQUIRED`; desautorizar desliga). Dados enviados: **somente o título da série (e ids)** — o título pode vir do nome do arquivo; nunca caminhos/usuários/vídeos.
- **Busca automática e em lote**: séries novas podem ser buscadas sozinhas; **reprocessar acervo** (`POST /api/admin/tvmaze/reprocess`, 202; `GET/PATCH /api/admin/tvmaze`; `POST test` com 409 `TVMAZE_NOT_READY`) varre todas as bibliotecas **inclusive "Não classificados"** — só séries; sem `refresh` tenta apenas o que não está vinculado; com `refresh: true` atualiza vinculados; `UNLINKED` é pulado; progresso via `activeJob`.
- **Um provedor por obra**: série vinculada (ou pendente) em TMDB **não é tocada** pelo TVmaze e vice-versa (`PUT`/`refresh` no outro → 409 `METADATA_OTHER_PROVIDER`; desvincular primeiro). Automático/lote **nunca** sobrescrevem vínculo, edição manual ou `lockedFields`. Série nova com os dois automáticos: **TMDB primeiro** (pt-BR); sem vínculo, **TVmaze** — que preenche **apenas campos vazios** (textos podem chegar **em inglês**; título/textos em português existentes ficam; **gêneros traduzidos**).
- **Distinção de remakes**: o vínculo manual TVmaze ajusta **ano e data de estreia**; ambíguo **nunca é escolhido sozinho** (ex. "Ben 10" 2005 × 2016). Por obra (`library.view` + `media.edit_metadata`): `GET .../tvmaze/search` (query/ano/`ignoreYear`; sem query usa título+ano da obra), `PUT` (202 job), `POST refresh`, `DELETE` (204; restaura o que veio do TVmaze; o automático **não religa** vínculo desvinculado manualmente). Miniaturas da busca via `posterUrl` (rota autenticada da própria API).
- **Episódios soltos**: arquivos já importados como "filme" solto podem ser **juntados à série** por ação explícita — `GET /api/media/:id/loose-episodes` (candidatos) e `POST` (`{items:[{itemId, season, episode}]}` → `{grouped}`; 409 `LOOSE_EPISODE_UNAVAILABLE` se o item mudou de estado/biblioteca ou tem vínculo/campo travado). Numeração **absoluta** (sem temporada) aparece com temporada/episódio **editáveis**; episódio existente entra como **outra versão**. **Arquivos não são movidos**; progresso e favoritos preservados. UI: "N episódios soltos encontrados" no detalhe da série. Além disso, arquivos parados na Caixa de Entrada só por nome não reconhecido **entram no próximo Escanear**.
- **Painel unificado Administração → Metadados** (`settings.manage`): cards **TVmaze (primeiro) e TMDB (opcional, abaixo)** na mesma tela; jobs `METADATA` ganharam o campo **`provider: 'tmdb' | 'tvmaze'`** na tela de Processamento.
- **Atribuição/licença TVmaze (conforme docs oficiais)**: obra com dados do TVmaze mostra **sempre, para qualquer usuário**, "Dados e imagens: **TVmaze**" (link validado só para `tvmaze.com`) e **"CC BY-SA 4.0"** (link para a licença). Sem chave/credencial — nada a cifrar.
- **Segurança de rede**: hosts fixos `https://api.tvmaze.com` e `https://static.tvmaze.com/uploads/images`; imagens cacheadas no servidor (`NEXORA_CACHE_DIR/tvmaze`, prévias em `tvmaze-preview` com expiração) e servidas pelas rotas autenticadas (`/api/artwork/:id`, `/api/metadata/tvmaze-preview/...`) — o navegador não contata o TVmaze em runtime. Rate limit local (429 `TVMAZE_RATE_LIMITED`) e erros do provedor mapeados; auditoria das ações de settings/reprocessamento/vínculo.

### Alterado

- Administração → TMDB vira **Administração → Metadados** (TVmaze + TMDB juntos); `GET /api/media/:id` ganha `tvmaze`, `rating.source` (`tmdb`/`tvmaze`) e `attribution` (dados TVmaze); cartões/listas não mudam; capa ausente (`posterUrl` null ou rota 404) mantém o placeholder. **TMDB permanece opcional para filmes e séries** com as regras da 0.2.6. **FFmpeg preservado**: provedores externos apenas completam; a geração local continua a fonte padrão (e única) sem consentimento.
- Imagem local e Compose: `nexora:0.2.7`; apresentação "Nexora 0.2.7".

### Validação inicial (2026-12-29)

- Suítes de lint/typecheck/build/versão, unitários, integração (PostgreSQL/Redis/FFmpeg reais; **TMDB e TVmaze simulados**, incluindo "Ben 10"/2005, remakes e episódios soltos) e E2E (principal + rápido + TVmaze, API local real) — **números, commit da rodada (`1017ea4`) e ambiente de avaliação (`avaliacao-v027-01`) registrados em `TASKS.md`** como validação inicial. Nenhum dado de instalação ou credencial de usuário foi usado nas execuções.
- **Limites**: **TMDB contra serviço/credencial real: não validado**; upgrade 0.2.6→0.2.7 **sem migração nova**, consentimentos desligados por padrão; **voltar só a imagem para a 0.2.6 após usar o TVmaze não é seguro** (jobs seriam tratados como TMDB; arte `tvmaze/` não reconhecida — reverter = restaurar o estado pré-upgrade, com filas isoladas); episódios soltos só com **seleção manual** (sem pré-seleção/desfazer automático; ambíguas excluídas); dados TVmaze podem vir em inglês.

## [0.2.6] - 2026-12-29 — Metadados do TMDB com credencial pessoal (consentimento, lote e correção manual)

**Publicada em 29/12/2026 (histórico)**: release no GitHub ([v0.2.6](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.6), tag = `e322131`) **e imagens no GHCR público** `ghcr.io/abacaximoon/nexora:v0.2.6`/`:latest` (linux/amd64; verificação anônima confirmou as duas tags com o mesmo digest `sha256:6e7abb299d471d68c4158d92196bc415361a41ec34db85a8daec9bcdb1732d4b`; publicação pelo workflow manual — [run 52453243396](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52453243396), Success, com inspeção da imagem, smoke e stack isolada no runner). **CI da árvore publicada: verde** ([run 52452394806](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52452394806): **296 verificações de integração com TMDB simulado**, **19 cenários E2E**, auditoria de produção sem críticas — 4 altos/3 moderados; relatório completo não bloqueante). A instalação pelo `compose.yaml` da tag (build local; `versionName` **Nexora 0.2.6** sincronizado) segue a via oficial. As seções `0.2.5` e anteriores permanecem como histórico publicado/datado.

### Adicionado

- **Provedor de metadados TMDB (o primeiro externo do produto)** com **credencial pessoal** (token de leitura v4 ou chave v3) e **consentimento explícito** como dupla porteira: `ready = configurado && consentido`; **nenhuma chamada sai do servidor sem os dois** (desligar o consentimento também desliga o enriquecimento automático e bloqueia teste/reprocessamento — 409 `TMDB_NOT_READY`). Dados enviados ao TMDB: **somente título, ano e identificadores das obras** (o título pode vir do nome do arquivo); nunca caminhos, nomes de usuário ou vídeos. Idioma fixo `pt-BR`.
- **Painel Administração → TMDB** (`settings.manage`): salvar/remover credencial (a API **nunca devolve** o valor — só `source`/`credentialType`; credencial vinda de `NEXORA_TMDB_CREDENTIAL` não pode ser trocada/removida pelo painel — 409 `TMDB_CREDENTIAL_FROM_ENV`; formato inválido — 400 `TMDB_CREDENTIAL_INVALID`; salvo ilegível é sinalizado para re-informar), toggle de consentimento, toggle de enriquecer **novos** envios (`autoEnrich`; ligá-lo sem consentimento — 400 `TMDB_CONSENT_REQUIRED`), **testar conexão**, e **reprocessar acervo** em lote (`POST /api/admin/tmdb/reprocess`, 202 com job; inclui "Não classificados"; sem `refresh` só tenta o que não está vinculado, com `refresh: true` atualiza os vinculados; `UNLINKED` é pulado) com progresso em `activeJob`.
- **Painel por obra** (`library.view` + `media.edit_metadata`): **Procurar no TMDB** (query/ano/`ignoreYear`; série só aceita `tv`, demais só `movie` — 400 `TMDB_TYPE_MISMATCH`), **vincular** (202 job), **atualizar** e **desvincular** (204; remove os dados do TMDB e **restaura os valores anteriores**); status `NONE/PENDING/MATCHED/AMBIGUOUS/NOT_FOUND/UNLINKED` na obra, com `tmdb.error` em texto pronto. A UI repete `GET /api/media/:id` enquanto `PENDING`. `lockedFields` (edições manuais) **nunca são sobrescritos**.
- **Dados novos na página da obra**: `tmdb` (estado do vínculo), `rating` (avaliação da comunidade 0–10 + nº de votos), `cast` (atores/diretores/roteiristas com foto) e pôster por temporada; episódios e temporadas recebem título/descrição/imagem do TMDB quando existirem.
- **Cache próprio de imagens do TMDB**: downloads via autenticado pela rota existente `GET /api/artwork/:id` (padrão estrito `tmdb/<sha256-32>.jpg` sob `NEXORA_CACHE_DIR`; compartilhado entre obras; o navegador **não** busca nada em `image.tmdb.org` em runtime) e miniaturas de resultados de busca em `GET /api/metadata/preview/:file` (`tmdb-preview/`, limpeza automática após 7 dias). Jobs `METADATA` (tela Processamento; `targetId` = obra ou `'bulk'`; resultado por obra `{outcome}` e por lote `{total, matched, ambiguous, notFound, skipped, failed}`; fila consumida pela própria API, que recupera pendentes na subida).
- **Segurança da credencial**: valor do painel cifrado **AES-256-GCM** no banco, com chave local em `NEXORA_CONFIG_DIR/tmdb.key` (gravação atômica, modo `0o600`) — um dump do banco sozinho não revela o segredo; perder o `/config` torna a credencial ilegível (pede re-informação). Erros do TMDB não vazam a credencial. Hosts fixos `https://api.themoviedb.org/3` e `https://image.tmdb.org/t/p`; o hook de teste `NEXORA_TMDB_TEST_URL` só é aceito **fora de produção e em loopback** (a config rejeita e não ecoa o valor). Rate limits locais por usuário em teste/busca/previagem (429) e falhas do TMDB mapeadas: 502 `TMDB_AUTH_FAILED`, 502 `TMDB_UNAVAILABLE`, 429 `TMDB_RATE_LIMITED`. Auditoria `tmdb.*` em toda mudança de settings/credencial/vínculo/reprocessamento.
- **Atribuição oficial TMDB**: aviso em inglês **ipsis litteris** ("This product uses the TMDB API but is not endorsed or certified by TMDB.") + tradução de apoio, **logo oficial empacotado localmente** (`tmdb-logo.svg`, sem fetch em runtime) com link para themoviedb.org, em "Sobre/Créditos" (Configurações/Sobre), com destaque **menor que a marca Nexora**.
- **Migração aditiva** `20270102000000_person_external_id`: `Person.externalId` (nullable, índice único) para não duplicar pessoas entre provedor e catálogo. `prisma migrate deploy` na subida da API; nada é apagado.

### Alterado

- Imagem local e Compose: `nexora:0.2.6`; apresentação "Nexora 0.2.6"; `.env.example` documenta `NEXORA_TMDB_CREDENTIAL` (opcional) e o papel do `NEXORA_CONFIG_DIR`. Navegação administrativa ganha a página "TMDB" (visível só com `settings.manage`).

### Corrigido

- **Repetição manual (retry)** das operações do TMDB que falharem, sem precisar recriar o vínculo.
- **Fallback local quando o JPEG em cache não existe**: a UI usa a arte local do vídeo/inicial do título em vez de imagem quebrada.
- **Resultado do job de lote** agora completo e legível na tela de Processamento.
- **Trava na gravação da chave** local do cofre da credencial (`tmdb.key`), evitando corrida entre instâncias de escrita.

### Teste e validação (29/12/2026) e limites

- **Local (final)**: `npm run lint` **0 erros/0 avisos**; `typecheck`/`build` saída 0; `version.mjs --check` OK; **579 testes passando + 1 ignorado** (caso de symlink no Windows; por área 22+66+220+65+157+49). Vite mantém o aviso de chunk > 500 kB — principal **869,73 kB**. **E2E: 19 principais + 2 de configuração rápida + 1 do TMDB** (API/worker reais; só o TMDB simulado em loopback; detalhe em `TASKS.md`).
- **CI da árvore publicada: verde** ([run 52452394806](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52452394806)): **integração 296 verificações, 0 falhas** com PostgreSQL/Redis/FFmpeg reais e **TMDB simulado** (inclui série de 2005 em Não classificados e remake com troca manual de vínculo), **19 E2E na CI**, auditoria de produção **sem críticas** (4 altos, 3 moderados) e relatório completo **não bloqueante** (2 críticos, 6 altos, 4 moderados nas ferramentas de desenvolvimento).
- **Publicação da imagem**: [run 52453243396](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52453243396) Success — inspeção da imagem, smoke e **stack isolada no runner**; digest anônimo verificado igual nas duas tags (`sha256:6e7abb…32d4b`). **Não testado com credencial/serviço TMDB real**; **a subida no servidor do usuário não foi testada** (validação final é do administrador).
- **Avaliação limpa FINAL `avaliacao-v026-02`** (`http://127.0.0.13:8597/setup`: `/api/health` `ok`/`0.2.6`, `needsSetup: true`, `skipAvailable: true`, padrão `MINIMAL`, `User`/`Session`/`Library`/`MediaItem` zerados; **Chromium conferiu o botão do modo de teste sem clicar**; sem seed). A avaliação anterior `avaliacao-v026-01` permanece preservada (detalhes em `TASKS.md`).
- A migração **0.2.5→0.2.6 foi testada em banco sintético isolado, preservando os registros**. **Rollback após jobs `METADATA` não é simples** (a 0.2.5 não os entende): requer restaurar backup consistente prévio em ambiente isolado, **sem misturar filas/Redis** entre versões.

## [0.2.5] - 2026-12-29 — Miniaturas reais, interfaces unificadas (Beta = Minimalista) e "Pular configuração" para testes

**Release pública** publicada em 29/12/2026 com autorização explícita do dono: [v0.2.5 no GitHub](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5) (tag = `ba0e9ac`, código-fonte) **e imagem no GHCR público do projeto** — `ghcr.io/abacaximoon/nexora:v0.2.5` e `:latest` com o mesmo digest `sha256:5a4334335eb550f46962c32b2894e3830e93c880be9ebc0fb455de95eb6b34df`, linux/amd64, versão `0.2.5` na imagem; publicação pelo workflow manual `publish-ghcr-current.yml` ([run 52443560893](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52443560893), `main` em `6518528`, Success), com inspeção de camadas, smoke e stack isolada (API/worker/SPA) validada no runner e **leitura anônima confirmada**. O `compose.yaml` da tag mantém o **build local** como via oficial; a imagem pronta está documentada em [docs/DOCKER.md](docs/DOCKER.md#atualização-pela-imagem-pública-do-ghcr-025-sem-login). **CI verde na árvore enviada** ([run 52439880882](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52439880882), commit `536486f`): lint/tipos/testes, integração **221/0 na CI**, E2E **19 na CI** (os 2 opt-in seguem locais), build da imagem Docker (a CI não publica) e auditoria. A validação local de 28/12/2026 abaixo é preservada (detalhe em `TASKS.md`). `versionName` **Nexora 0.2.5** sincronizado (raiz, workspaces, lockfile, `compose.yaml`). **Sem migração nova**: reusa a tabela `Artwork` e o enum `JobType.THUMBNAIL` (`prisma migrate diff` sem divergência). As seções `0.2.0-beta.1/2/3` abaixo permanecem como histórico datado.

### Adicionado

- **Miniaturas, capas e fundos gerados do próprio vídeo (FFmpeg):** quadro pseudoaleatório **determinístico** entre 15% e 80% da duração (seed por item; fallback de 5 s; uma nova tentativa se a extração falhar), sempre via `execFile` **sem shell** com `-protocol_whitelist file`. Presets: still do episódio **640×360**; fundo **1280×720** e pôster **480×720** (recorte central 2:3) da obra — capa e fundo saem do **mesmo quadro**; arte externa (`remoteUrl`) **nunca é substituída**.
- **Job `THUMBNAIL` com prioridade baixa no BullMQ:** enfileira em upload importado, commit da Caixa de Entrada e **Escanear** (arquivo novo/alterado + backfill do acervo já indexado, recriando imagens apagadas do cache); falha real de extração suspende o backfill automático por 24 h; **limpeza horária** remove só órfãs próprias com mais de 1 h do cache `NEXORA_CACHE_DIR/thumbnails`.
- **Rota autenticada `GET /api/artwork/:id`** (`library.view`, visibilidade por biblioteca): serve apenas JPEG local do cache, com `Cache-Control: private, max-age=604800, immutable`, `HEAD` sem corpo e 404 **sem vazar caminhos** do servidor. Polling limitado enquanto faltam artes (2,5 s; até 8/12 tentativas) e **resumo dos jobs** na administração ("N imagens geradas", "N sem imagem").
- **"Pular configuração (modo de teste)"** no assistente — função **exclusiva para desenvolvimento/testes**: gate `NEXORA_SETUP_SKIP` (`true` fora de produção; **`false` em produção/Docker** — o Compose repassa `${NEXORA_SETUP_SKIP:-false}`; `.env.example` só comentada, com aviso "Nunca habilite em servidor exposto"). `GET /api/setup/status` devolve `skipAvailable`; `POST /api/setup/skip` (público só durante o setup, mesmo rate limit 20/10 min e checagem de `Origin`) cria, sob a **mesma advisory lock do setup**, o admin de testes `admin@nexora.local` (senha forte exibida **uma única vez**; só o hash argon2 vai ao banco) e a biblioteca **Não classificados**; erros 403/409/429. **Risco conhecido:** habilitar o skip em servidor exposto permite que qualquer visitante crie um administrador.
- **Interface unificada (Beta = Minimalista):** as duas opções (`uiVariant` por conta + padrão do servidor, ambos continuam persistidos) renderizam **o mesmo desenho da Beta 3** — menu lateral **fixável**, "Buscar no acervo", "Olá, {nome}", **destaques rotativos** (pausáveis) e **primeiro acesso**; `data-ui` sempre `minimal`; o seletor mostra descrição/prévia idênticas (só nome/marcação mudam). **Removidos:** `features/beta/*` (catálogo editorial), `styles/beta.css`, tokens `[data-ui='beta']` e a fonte **Bricolage Grotesque** (`docs/LICENSES.md` passa a listar só Inter e Manrope). Estágios anteriores do ciclo — "sala de projeção" (`Newsreader`), unificação clássica e "sala de cinema editorial" (`Italiana`/`Cormorant`, rodada 05; desinstaladas) — ficaram **só como histórico**; a avaliação 06 confirmou por comparação independente (41/41 arquivos compilados) que as rodadas 04/06 eram idênticas.

### Alterado

- `posterUrl`, `backdropUrl` e `stillUrl` passaram a apontar para `/api/artwork/<id>` quando há arte local gerada (ou a URL externa quando houver `remoteUrl`); continuam `null` enquanto a imagem não existe.
- Imagem local e Compose: `nexora:0.2.5`; apresentação "Nexora 0.2.5" (selos e avisos de desenvolvimento seguem em login/wizard/Configurações/Sobre/admin).

### Corrigido

- Extração perto do fim do vídeo não publica mais imagem inexistente (só publica arquivo válido; escrita em temporário + renomeação).
- `THUMBNAIL_FAILED` ganhou mapeamento próprio no envelope de erros da API (500, mensagem genérica, sem caminhos do servidor).
- Gravação concorrente de capa/fundo da série serializada por advisory lock `nexora.artwork:<obra ou episódio>`; órfãos do próprio job são descartados sem apagar arte externa.

### Validação (local, 28/12/2026) e limites

- `npm run lint` **0 erros/0 avisos**; `typecheck`/`build` com saída 0; `version.mjs --check` OK; **473 unitários passando**; E2E Chromium **19+2** (spec principal 19/19 + 2 opt-in), com o cenário 9 conferindo **o mesmo desenho** e a **persistência das preferências** nas larguras 360/768/1200/1440 (**32/36 capturas idênticas** entre as opções, 4 só pela marcação; catálogos vazios simulados) e o cenário 1 exigindo a **ausência** do botão de skip em produção; skip conferido em teste à parte. A **integração (registro local anterior: 221/0) não foi reexecutada** nesta rodada local — a **CI do envio** (run 52439880882) rodou integração **221/0** e E2E **19/19**, com build da imagem (a CI não publica); a **publicação** da imagem veio do workflow manual no GHCR público (run 52443560893, 29/12/2026), com camadas, smoke e stack isolada API/worker/SPA verificados **no runner**; a **subida em servidor real** não foi executada; o build da avaliação serve `index-DcOnlUmb.js` (aviso do Vite > 500 kB mantido).
- Ambiente de avaliação limpo novo (`avaliacao-v025-07`; estado verificado na entrega em `TASKS.md`); avaliações anteriores permanecem preservadas nos registros internos.
- **Não testados:** Docker/Dockge reais com dados, Linux, HDR, Firefox/Safari, aparelho físico, leitor de tela, zoom 200% e acervos grandes; a conferência visual usou catálogos vazios simulados e vídeos sintéticos. **Sem licença definida** (a publicação de 29/12/2026 não alterou a licença). Software pré-1.0: a interface pode voltar a mudar.

## [0.2.0-beta.3] - pré-release privada com código-fonte e imagem Docker privada

Para atualizar, use o código completo da tag `v0.2.0-beta.3` e siga o [guia de atualização](docs/DOCKER.md). Não há instalação automática nem nova migração de banco em relação à Beta 2. A CI passou em todos os trabalhos — lint, tipos, testes/integração, E2E, build da imagem (sem publicar) e auditoria ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)); pré-release privada com código-fonte e imagem Docker privada em [v0.2.0-beta.3](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3).

### Publicado

- Após autorização explícita do dono, a imagem da versão foi publicada inicialmente **como pacote privado** no GHCR do projeto (tags `v0.2.0-beta.3` e `latest`) pelo novo workflow manual `publish-ghcr-current.yml` (exige `main`, confirmação, tag SemVer ≥ 0.2 e CI verde; constrói, inspeciona, sobe stack de teste e publica) — [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144), sucesso. Ainda em 28/12/2026, outra execução manual do mesmo workflow (run [52367134349](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52367134349), commit `5fbf9b5`) publicou as duas tags no **pacote público** do projeto no GHCR, com leitura anônima confirmada — há via pública de imagem da Beta 3 sem login (registro conferido na release em 29/12/2026). O pacote histórico da 0.1 e os workflows travados na `v0.1.0` seguem preservados. A release `v0.2.0-beta.3` continua sem assets binários e foi editada para incluir a referência às imagens e aos runs. Sem deploy. (À época o repositório era privado; com a publicação de 29/12/2026, a pré-release permanece como registro histórico.)

### Corrigido

- O contexto de build do Docker inclui as declarações necessárias para compilar os testes da interface. A imagem de execução continua recebendo apenas a interface compilada.
- O menu de contexto dos cartões de mídia não deve selecionar uma obra ao soltar o botão direito antes de escolher uma ação.

## [0.2.0-beta.2] - tag histórica, sem pré-release

A tag foi preservada. Os [testes locais](TASKS.md) passaram, mas a [CI no Linux](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190) encontrou falhas de compilação no Docker e no cenário 18 de movimentação de obras. Para instalar, prefira a **0.2.5** (release pública com imagem no GHCR; alternativa histórica: Beta 3).

### Adicionado

- **Biblioteca de sistema "Não classificados"**: única, protegida contra exclusão, renomeação, troca de tipo e de pastas, com pastas reservadas de prefixo `.nexora-` (invisíveis ao scan de outras bibliotecas e vetadas como pasta manual). Criada **no setup** (depois das bibliotecas escolhidas) ou, em instalação existente (upgrade), **somente quando a configuração já terminou** — nunca antes do setup. É **compartilhada**: recebem acesso o Administrator e todos os papéis com permissão de envio (sincronizado na criação/edição de papel); Guest/Kids ficam de fora. Pode ser ocultada do catálogo por usuário quando vazia.
- **Envio automático por prioridade de destino**: soltar no **cartão** de uma biblioteca usa o cartão; fora dele, a **biblioteca aberta**; em seguida, a **biblioteca padrão** da conta; por fim, **Não classificados**. Sem nenhuma disponível, o arquivo vai para a Caixa de Entrada. O destino apontado pelo usuário nunca é substituído em silêncio — biblioteca sem acesso aborta o envio. O servidor replica a cadeia (padrão → sistema) para clientes que não indicam destino, cria a pasta gerenciada que faltar e recusa 507 quando o destino não comporta o arquivo; destino offline não impede o envio (o item aguarda reprocessamento na Caixa de Entrada).
- **Preferências de envio** em `PATCH /api/auth/preferences`: `defaultLibraryId` (`null` = biblioteca de sistema), `duplicatePolicy` (`REVIEW`/`SKIP`) e `hideEmptySystemLibrary`; migração aditiva `20270101000000_system_library_preferences`.
- **Duplicados por conteúdo na biblioteca (`SKIP`/`REVIEW`)**: antes de importar, procura arquivos de mesmo tamanho na biblioteca e confirma por SHA-256 (hashes obsoletos são recalculados; catálogo travado). `REVIEW` marca **"Possível duplicata"** como conflito na Caixa de Entrada, preservado em reprocessamentos, para decisão do usuário; `SKIP` descarta o envio como **"Já existe (não adicionado)"**, ligando-o à obra existente e removendo apenas o temporário do próprio upload após confirmação no banco. O scan também aponta conteúdo idêntico que aponta para a mesma obra/episódio.
- **Movimentação lógica de obras** (`POST /api/libraries/move`, até 500 por operação): muda apenas a biblioteca da obra — ids, versões, arquivos, legendas e histórico permanecem; nada é copiado nem removido do disco, e o scan passa a reconciliar obras cujos arquivos ficaram em pastas de outras bibliotecas. Na interface: menu "Mover" e arrastar obras sobre o cartão.
- **Edição em massa** de ano, classificação e sinopse (`PATCH /api/libraries/batch`, até 500 obras).
- **Excluir biblioteca não vazia com transferência prévia** (`?transferTo=`): obras e pendências da Caixa de Entrada mudam de biblioteca antes da exclusão; só biblioteca vazia sai sem destino; a de sistema nunca é excluída.
- **Painel de transferências flutuante e não modal**: é possível minimizá-lo e navegar durante os envios. O navegador guarda o limite de envios simultâneos (1–4, padrão 2). O painel mostra o resultado e permite abrir a Caixa de Entrada ou a obra.
- **Envio de pasta por arraste nativo** (o drop percorre diretórios) e botão "Enviar pasta"; arquivos vazios ou de formato não suportado são recusados **antes** de enviar, com os nomes avisados.
- **Escuta em loopback por padrão**: fora de contêiner a API sobe em `127.0.0.1` (`NEXORA_HOST`, vazio por padrão; dentro de contêiner detectado usa `0.0.0.0`), e o Compose publica a porta em `127.0.0.1` por padrão (`NEXORA_BIND_ADDRESS` libera a rede).
- **Ambientes isolados** (lidos do código, ainda sem execução em Docker neste host): perfil Compose limpo exclusivo por versão/execução (`scripts/compose-fresh.mjs` — projeto, volumes, pasta de dados e segredos próprios, porta diferente de 8585, nunca lê o `.env` do repositório e nada remove) e lançador local por perfil (`scripts/local-beta.mjs` — portas reservadas protegidas, host só em `127.x.x.x`, porque o cookie separa por **host**, não por porta, e mídias próprias sem apagar dados de instalações anteriores).

### Alterado

- **Fim do limiar de importação**: no modo automático o worker não exige mais `autoOrganize` nem confiança ≥ 0.8 — `identifyForImport` sempre dá destino (nome limpo do arquivo ou "Vídeo sem título" como obra própria, nunca agrupada por acaso; filmes sem ano só viram nova versão com duração equivalente; séries sempre por temporada). A confiança ≥ 0.8 agora só distingue `MATCHED` de `NEEDS_REVIEW` na Caixa de Entrada; `autoOrganize` passou a ser apenas a política de nomes.
- **Diálogo de envio virou "Envio manual"**: por padrão os arquivos vão para a Caixa de Entrada; organizar automaticamente é escolha explícita, válida para qualquer biblioteca acessível.
- Lista de transferências cobre até 500 envios no servidor (páginas de 100) e persiste 200 no navegador; a API passou a sinalizar o envio duplicado no DTO.

### Corrigido

- Acesso revogado ou biblioteca removida **durante** o processamento não perde o arquivo: o worker reconfere a permissão na transação final e encaminha o item para a Caixa de Entrada com explicação, em vez de importar onde o usuário já não vê.
- Itens ignorados/possíveis duplicatas na central ganharam estado próprio ("Já existe (não adicionado)", "Ignorado" com ligação), sem travar em "Processando".

## [0.2.0-beta.1] - não publicado

Desenvolvimento local (registro de 28/12/2026). Apresentação "Nexora 0.2.0 Beta"; nada desta versão foi publicado, enviado ao GitHub ou executado em Docker.

### Adicionado

- **Duas interfaces completas** sobre a mesma API/rotas/dados: **Minimalista** (visual original, pequenos ajustes) e **Beta** (nova: cinematográfica, animada, shell recolhível, home dinâmica com hero/carrosséis/"continuar assistindo", experiência de primeiro acesso com arrastar-e-soltar, guia e pendências). Seleção por usuário em Configurações (`PATCH /api/auth/preferences`), padrão do servidor em Administração → Aparência (`settings.manage`); `data-ui` no `<html>`, tokens/classes `ui-*`; o bundle da Beta é carregado sob demanda (a Minimalista não baixa seu JS). Respeita `reduceMotion` do usuário (persistido) e `prefers-reduced-motion`.
- **Assistente de instalação novo**: boas-vindas, modos rápido (4 etapas) e avançado (11 etapas), progresso em %, etapas obrigatórias/opcionais, validação em tempo real, textos de ajuda, restaurar recomendados, voltar sem perder dados, resumo editável, retomada por rascunho em `localStorage` **sem a senha** (nunca persistida) e tela de conclusão. Metadados externos e transcodificação seguem não implementados e o assistente informa isso.
- Selos visuais de beta: "Nexora 0.2.0 Beta" com selo BETA e aviso de versão de desenvolvimento em login, wizard, Configurações, Sobre e admin; `versionName` em health e setup status; versão única no `package.json` raiz com `npm run version:sync` (workspaces/lockfile/`compose.yaml`; o teste `scripts/version.test.mjs` acusa divergência).
- Preferências expandidas: `uiVariant`, `uiVariantOverride`, `accentColor` (paleta `#397BFF` padrão, `#895CFF`, `#5F6CFF`, `#32D296`) e `reduceMotion`. `PATCH /api/auth/preferences` aceita os três novos campos (`null` = volta ao padrão; omitido mantém). Cor padrão unificada em `#397BFF` (migração `20261231000000_default_accent_color`, só o default da coluna — valores gravados não mudam).
- `GET /api/episodes/:id/playback` devolve `nextEpisode` (id, título, temporada, número, duração e progresso do próximo episódio disponível; seleção no backend, especiais não emendam com temporadas regulares).
- Migração aditiva `20261230000000_ui_variant` (enum `MINIMAL|BETA`, coluna nullable = segue o padrão do servidor). Bancos da 0.1.0 aplicam as duas migrações novas com `prisma migrate deploy` sem perda (validado na integração, que também exercita upgrade desde a migração inicial e `migrate diff` sem diferença).

### Alterado

- Docker/Compose consolidados em **um único `compose.yaml`** (4 serviços: `nexora`, `nexora-worker`, `postgres:17-bookworm`, `redis:7-bookworm`) com **build local** da imagem `nexora:0.2.0-beta.1` — sem registro/GHCR como caminho de instalação; o worker reutiliza a mesma imagem; só a porta 8585 é publicada; PostgreSQL/Redis em rede interna; healthchecks, `restart`, logs limitados; apenas `POSTGRES_PASSWORD`/`REDIS_PASSWORD` obrigatórios. Um único `NEXORA_DATA_PATH` (padrão `./data`) abriga `media/uploads/cache/transcode/backups` com subpastas criadas automaticamente; `config`, `postgres-data` e `redis-data` seguem volumes nomeados. Antes eram 4 arquivos compose (~400 linhas somadas) + `Dockerfile.download`; removidos `docker-compose*.yml` e o `Dockerfile.download`. O Dockerfile único (multi-stage) produz runtime enxuto (sem fontes/testes/docs; mantém FFmpeg, Prisma, entrypoint, PUID/PGID e migrações).
- Content Manager passou a acessar o gerenciamento de bibliotecas e armazenamento (correção de permissão).
- Limpeza de código: removidos o barrel `apps/web/src/components/ui/index.ts`, `useDebounce` (debounce unificado) e `findNextEpisode` (a lógica foi para o backend). `hls.js` mantido, carregado só sob demanda para um futuro HLS.

### Corrigido

- Auditoria da interface/fluxos: busca e "Voltar" na biblioteca com limite 200; debounce unificado; uploads com polling em lote (não param mais para sempre em "Processando"), central acompanhando até 500 envios em páginas de 100 e aviso de falha de rede; player com retry contínuo, legenda aplicada após retry, controles ocultos ficam inertes, menu "Mais" e painel inferior em telas estreitas, gravação de progresso serializada e "próximo episódio" sem baixar a série inteira; diálogos não fecham durante loading, com scroll e z-index corrigidos; acessibilidade (headings, "Mais" ativo, `aria-live` na paginação, área de clique de checkbox); estados de erro/refetch com `StaleNotice`; invalidação de cache específica e cards otimistas.
- A limpeza do worker não cancela mais um upload retomado ou concluído durante a expiração, e uma falha ao apagar um parcial não a interrompe.
- `npm run lint` agora com 0 erros e **0 avisos** (os 2 `react-hooks/exhaustive-deps` da 0.1 foram resolvidos).

## [0.1.0]

Tudo abaixo estava na árvore de desenvolvimento até o primeiro push, em 28/12/2026 (`5dac6e1`, tag `v0.1.0`).

### Adicionado

- **Infraestrutura (v0.1)**: monorepo npm workspaces; schema Prisma com migrações `20261227000000_init`, `20261228000000_media_pipeline` e `20261229000000_processing_job_target_index`; scripts `generate-env.mjs`, `integration.mjs` e `run-optional.mjs`; Dockerfile multiestágio, entrypoint com PUID/PGID via gosu/tini e docker-compose com API, worker, PostgreSQL 17 e Redis 7 (rede interna, healthchecks, logging rotacionado) — **escritos e revisados; build validado na CI em 28/12/2026, execução da stack segue sem teste**.
- **Setup atômico**: `POST /api/setup` em transação única com advisory lock (`pg_advisory_xact_lock`), dupla checagem do flag `setup.completed`, criação de admin, papéis, locais e bibliotecas, pastas criadas só após aceite do banco e desfazidas em caso de falha; assistente frontend com 12 etapas validadas.
- **Autenticação e acesso**: login argon2id (64 MiB, 3 iterações) com semáforo de concorrência, sessões opacas com hash SHA-256, cookie `HttpOnly`/`SameSite=Lax`/`Secure` condicional, dispositivos, bloqueio progressivo (5→1 min, 8→5 min, 11→15 min), limite por IP, dummy hash para tempo uniforme; RBAC com 18 permissões e papéis padrão (Administrator, Content Manager, User, Guest, Kids) + `LibraryAccess` por biblioteca.
- **Armazenamento e bibliotecas**: locais com status `READY/READ_ONLY/MISSING/UNAVAILABLE`, uso por biblioteca, checagem manual, detecção de montagem desmontada via `filesystemId`, bibliotecas com múltiplos diretórios e pastas sem sobreposição.
- **Ingestão (v0.2 + adiantamento v0.3)**: servidor tus 1.0.0 (creation+termination) com reserva de espaço, locks por upload, retomada via `HEAD`, expiração configurável; central de transferências com pausa/continuação/cancelamento/reprocessamento e blocos de 64 MiB; importação automática com confiança ≥ 0.8; Caixa de Entrada com pré-visualização em streaming (Range), edição de sugestão, reprocessar, commit (inclusive no lugar, sem mover arquivos do armazenamento), ignorar/restaurar com lixeira lógica; scan de bibliotecas idempotente que preserva arquivos e decisões manuais; legendas sidecar `.pt-BR.srt` etc.
- **Catálogo e reprodução**: busca com `pg_trgm` sem sensibilidade a acento, filtros (tipo, gênero, ano, assistido, ordenações), Início com fileiras, detalhe de filme/série com temporadas/episódios, favoritos/minha lista, progresso com conclusão em ≥ 95%, histórico em sessões; streaming Direct Play com Range/HEAD, conversão SRT→VTT (≤ 10 MiB, UTF-8/UTF-16/CP1252), player com atalhos, PiP, tela cheia, velocidade, próximo episódio e retomada.
- **Administração**: visão geral com métricas reais (acervo, serviços, sistema, armazenamento), gestão de usuários/papéis/permissões com `assertWithinActor` e advisory lock de administradores, sessões ativas com revogação, registros de auditoria, tela de processamento com retry/cancel, botão de scan por biblioteca.
- **Plataforma API**: envelope de erro `{error:{code,message,details?}}`, paginação `{items,page,limit,total,totalPages}`, `/api/health` com degradação sem Redis, Swagger em `/api/docs` e `/api/openapi.json`, headers de segurança via helmet, `TRUST_PROXY`, tempo de requisição longo para uploads.
- **Frontend**: design system (tokens Tailwind 4, tema escuro, acento configurável), AppShell responsivo com navegação mobile, estados de carregamento/erro/vazio padronizados, PWA inicial (manifest; sem service worker).
- **Testes e ferramentas**: unitários por workspace (vitest — 166 casos passando em 28/12/2026: shared 17, media 51, api 62, worker 1, web 35), script de integração fim-a-fim com PostgreSQL/Redis/FFmpeg reais (137 verificações, 0 falhas) e suíte E2E Playwright com **10/10 aprovados em execução real** (34,4 s; desktop + mobile 390×844), com `playwright.config.ts`, ESLint 9 (`eslint.config.mjs`; `npm run lint` com 0 erros e 2 avisos) e scripts raiz `lint`/`lint:fix`/`test:e2e`; workflows `.github/workflows/ci.yml` (quality, e2e, docker sem push, audit) e `publish-ghcr.yml` (publicação só com confirmação explícita) — **validados estaticamente com actionlint 1.7.12 e executados com sucesso em 28/12/2026** (CI: run 52238077854; publicação privada: run 52238662305, workflow então simplificado para apenas dispatch manual na tag `v0.1.0` com `confirm=true`).
- **Resiliência verificada**: API e worker reiniciados com banco e arquivos mantidos — saúde `ok`, login, contagens do acervo, fileiras do Início e histórico preservados (28/12/2026).
- **Publicação inicial (28/12/2026, privada)**: push do `main` (`5dac6e1`) com tag `v0.1.0` em `Abacaximoon/nexora-0.1`; CI run 52238077854 verde (`quality` incl. integração, `e2e`, `docker` — compose base+dev, build, inspeção FFprobe, arquivos e `sh -n` —, `audit` com relatório completo não bloqueante); `publish-ghcr.yml` restrito a dispatch manual na tag `v0.1.0` com `confirm=true`, executado no run 52238662305 com verificação pós-push (repo e pacote PRIVATE, leitura anônima negada) da imagem `v0.1.0` no GHCR do projeto (digest `sha256:fbce3692dff2b3fa598dc3ba79ec62ebc14b24cad143c4be4efbde56a26644a0`). Subida da stack, pull no host e instalação Dockge/Proxmox **não testados** — a cargo do usuário.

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
- À época não havia licença definida (repositório privado); a CI rodou verde em 28/12/2026 e a `v0.1.0` foi publicada como **pacote privado** no GHCR — não havia release pública nem artefato sob licença aberta. (Situação de licença inalterada na publicação de 29/12/2026: o repositório ficou público, mas **ainda não há `LICENSE`**.)
- `npm audit` de produção passa sem críticas; o relatório completo (dev/ferramentas) ainda acusa alertas conhecidos (2 críticas, 6 altas, 4 moderadas na cadeia Prisma CLI/BullMQ/Vitest).
- `npm run lint` mantém 2 avisos `react-hooks/exhaustive-deps` (`Player.tsx`, `ExplorePage.tsx`); o build web gera chunks grandes (~798 kB principal; `hls.js` ~597 kB sob demanda).
- E2E cobriu apenas Chromium e o fluxo principal: reprodução MKV, seleção de pasta pelo SO, pausar/retomar na UI, papéis Guest/Kids/Content Manager e acessibilidade completa seguem sem cobertura automatizada.

### Notas de versão

- `0.1.0` (nos `package.json`) corresponde à linha de desenvolvimento que entrega a fundação (v0.1) + fatia vertical (v0.2) + adiantamentos da v0.3. Em 28/12/2026 recebeu a tag `v0.1.0` e virou **imagem privada** no GHCR. **Não anunciar como versão estável ou release pública.**
