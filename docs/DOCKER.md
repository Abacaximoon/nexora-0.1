# Docker

A árvore atual é a **`0.2.8`** (motor de metadados multi-provedor **sem chave** — AniList/Jikan/Kitsu/Wikidata+Wikipédia —, animes e miniaturas representativas por FFmpeg; migração **aditiva** `20270103000000_metadata_engine`). **A 0.2.8 não foi publicada**: não há release no GitHub nem imagem no GHCR (`ghcr.io/abacaximoon/nexora:v0.2.8` **não existe**) — a via desta versão é o **(a) build local** da imagem a partir do código, com o
`compose.yaml` da raiz (imagem `nexora:0.2.8`), via `docker compose` ou Dockge. Histórico publicado: release de referência [v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7) e imagem `ghcr.io/abacaximoon/nexora:v0.2.7` (há `:latest`), linux/amd64; imagens públicas `v0.2.6`/`:latest` (run [52453243396](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52453243396): inspeção, smoke e stack isolada no runner; digest `sha256:6e7abb…32d4b`) e `v0.2.5` (run [52443560893](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52443560893); digest `sha256:5a4334…6b34df`) — ver [Atualização pela imagem pública](#atualização-pela-imagem-pública-do-ghcr-025-sem-login).
Histórico: a **Beta 3** (`0.2.0-beta.3`) teve imagem no GHCR **privado** do projeto (tags `v0.2.0-beta.3` e `latest`; depois também em cópia pública) — ver
[Atualização pelo GHCR privado](#atualização-pelo-ghcr-privado-imagem-pronta); esse caminho histórico **não** é a via da 0.2.6.
São 4 serviços (`nexora`, `nexora-worker`, `postgres`, `redis`); só a porta 8585 é publicada — e,
por padrão, **apenas no próprio servidor** (loopback).

**Estado:** a stack **nunca foi subida em Docker neste host**, em nenhuma árvore 0.2. Histórico (28/12/2026, Beta 3):
a imagem foi compilada e inspecionada na CI ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)) e publicada no pacote privado com subida de uma stack de teste no runner Linux ([run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)). Na `0.2.5`, a CI do envio (run 52439880882) compila a imagem sem publicar; a **publicação** veio do workflow manual (run 52443560893, 29/12/2026), que inspecionou camadas, rodou smoke e subiu uma **stack isolada (API/worker/SPA) no runner** — mas a stack **no host do usuário** e o **upgrade real com dados da 0.1** continuam sem teste; essas validações de runner não simulam uma atualização com os dados do seu servidor. Na **`0.2.6`** (29/12/2026, histórico): publicada (release `v0.2.6`, tag `e322131`; imagens `nexora:v0.2.6`/`:latest` no GHCR público — run [52453243396](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52453243396): inspeção da imagem, smoke e stack isolada API/worker/SPA **no runner**); **CI do envio verde** (run [52452394806](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52452394806): **integração 296/0 com TMDB simulado**, 19 E2E, auditoria de produção sem críticas); cobertura local registrada em `TASKS.md`. Nada foi exercitado com credencial TMDB real. Na **`0.2.7`** (histórico): validação inicial (suítes, integração com provedores simulados, E2E com API local real) registrada em `TASKS.md`; **provedores contra os serviços reais (fora os pontos registrados) e a subida no servidor do usuário não foram validados**. Na **`0.2.8`** (29/12/2026): validação local registrada em `TASKS.md` (suítes; integração com PostgreSQL/Redis/FFmpeg/API/worker reais e **provedores do motor simulados em loopback**; E2E com API/worker reais; sondas reais pontuais de AniList, Kitsu e Wikidata/Wikipédia) — **Jikan não foi validado ao vivo** (host inacessível nesta rede) e **TMDB real segue não validado**; a **imagem 0.2.8 não foi publicada** (sem GHCR/release) e a **subida da stack no servidor do usuário não foi testada** nesta rodada.

## Requisitos

- Docker + Compose v2 (ou Dockge) em host Linux (ou Docker Desktop); FFmpeg/FFprobe vão na imagem.
- Acesso à internet no primeiro build (imagens base, pacotes apt e npm).

## Passo a passo

1. Obtenha o código do repositório no servidor. No Dockge, coloque-o na pasta da stack: o build
   precisa do código, não apenas do `compose.yaml`.
2. Crie o `.env` ao lado do `compose.yaml` (`node scripts/generate-env.mjs`, ou à mão).
   Obrigatórios: `POSTGRES_PASSWORD` e `REDIS_PASSWORD`, distintos, aleatórios e em hexadecimal.
3. Opcionais: `NEXORA_DATA_PATH` (padrão `./data`), `NEXORA_PORT` (8585), `PUID`/`PGID` (1000), `TZ` e, para metadados externos, `NEXORA_TMDB_CREDENTIAL` (token de leitura v4 ou chave v3 da **sua** conta TMDB; vazio = informe pelo painel **Administração → Metadados**; o **TVmaze não usa credencial** — só consentimento no mesmo painel). **Nunca versione o `.env`**; nada sai ao TMDB/TVmaze sem o consentimento dado no painel.
4. Suba: `docker compose up -d --build`.
5. Acesse `http://127.0.0.1:8585` no próprio servidor. A primeira pessoa a concluir o assistente
   vira administradora. Mantenha `NEXORA_BIND_ADDRESS` no padrão local pelo menos durante a configuração e a avaliação inicial.
   O botão **"Pular configuração (modo de teste)"** do assistente vem **desligado** no Docker: o
   Compose repassa `NEXORA_SETUP_SKIP: ${NEXORA_SETUP_SKIP:-false}` e o contêiner roda com
   `NODE_ENV=production`. Só habilite (`NEXORA_SETUP_SKIP=true`) em **teste isolado e local** —
   num servidor exposto, **qualquer visitante poderia criar um administrador** antes do setup.

Para parar sem perder dados: **Stop** na stack (ou `docker compose down`). `docker compose down -v`
apaga os volumes nomeados, inclusive o banco (não apaga `NEXORA_DATA_PATH`).

## Atualização pela imagem pública do GHCR (0.2.5, sem login)

Desde 29/12/2026 há imagem pública da 0.2.5 no GHCR do projeto (`ghcr.io/abacaximoon/nexora:v0.2.5`
e `:latest`, mesmo digest, linux/amd64; publicação autorizada pelo dono — run 52443560893, com build,
inspeção de camadas, smoke e stack isolada API/worker/SPA validada **no runner**; leitura anônima
confirmada; a imagem reporta versão `0.2.5`). Não exige `docker login`. Para usar/actualizar:

1. **Backup antes**: dump do banco, volumes `config`/`postgres-data`/`redis-data`, pastas de
   `NEXORA_DATA_PATH` (sobretudo `uploads`) e o `.env` atual ([rotina manual](#backup-ainda-sem-rotina-no-produto)). **Não apague volumes** nem o projeto.
2. **Convertendo o Compose de build local para imagem pronta** (o `compose.yaml` da árvore é da via build): além de **remover o bloco `build:`**, **remova as linhas `pull_policy:` dos dois serviços** — a API traz `pull_policy: ${NEXORA_PULL_POLICY:-build}` e o worker `pull_policy: never`; com elas, o Compose **nunca puxa** uma tag nova do registro (ou **defina `always` em ambos**) — e **remova/ajuste `NEXORA_PULL_POLICY` no `.env`/env** (padrão `build`; use `always` se mantiver a variável). Aponte **API e worker para a MESMA imagem** `ghcr.io/abacaximoon/nexora:latest` (ou a tag fixa, preferível), mantendo volumes, segredos e montagens intactos.
3. **Se a stack do usuário já usa imagem pronta** (`ghcr.io/abacaximoon/nexora:latest` sem `build:` — o caminho prático da Beta 3), basta conferir as tags e fazer o Update.
4. **Mantenha `/cache` compartilhado entre API e worker** (as artes geradas vivem em `/cache/thumbnails`;
   a limpeza horária é do worker). Preserve também as montagens de `NEXORA_DATA_PATH`.
5. No Dockge, **Update** puxa a imagem e recria a stack — sem código do Git no servidor.
6. Confirme em `http://127.0.0.1:8585/api/health` o `version: 0.2.5` e `status: ok`; valide worker,
   catálogo, reprodução e pendências. **Sem migração nova em relação à Beta 3** (as aditivas da 0.2 já
   estão no schema).

A verificação da publicação rodou em ambiente isolado no runner; **a subida no seu servidor e o
upgrade com dados reais (0.1→0.2) não foram testados** — a validação final no seu ambiente é sua.
**Não conte com rollback simples depois de rodar jobs `METADATA`** (TMDB): a 0.2.5 não os entende.
Se precisar reverter, restaure o **backup consistente prévio** em ambiente **isolado** — banco +
volumes + dados juntos, **sem misturar filas** (não aponte a versão antiga para o Redis que processou
jobs da nova) — e valide a restauração antes de voltar ao serviço.

## Upgrade para a 0.2.8 (Dockge; build local desta árvore — e não volte após usar o motor)

Bloco curto específico da 0.2.8 (demais passos: mesmo checklist dos upgrades anteriores):

1. **Nenhuma credencial, chave, `.env` ou configuração pós-Docker nova** para o motor de metadados sem chave (AniList/Jikan/Kitsu/Wikidata+Wikipédia): ele só exige a **autorização única** no assistente (passo **"Identificação automática de mídias"**, sem pré-seleção; em upgrade vem **desligada** e pode ser dada depois em **Administração → Metadados e provedores**). **FFmpeg já vai na imagem** (miniaturas locais). TMDB (credencial própria) e TVmaze (consentimento próprio) seguem opcionais e inalterados.
2. **Backup consistente antes**: banco (`pg_dump`), volumes `config`/`postgres-data`/`redis-data`, `NEXORA_DATA_PATH` e `.env`. A migração **`20270103000000_metadata_engine` é aditiva** (tabelas `MetadataField`/`MetadataHistory`/`MetadataCacheEntry` e campos novos em `MediaItem`/`Episode`; nada é apagado) e roda sozinha na subida da API.
3. **Dados novos vivem em volumes persistentes**: imagens dos provedores em `/cache/anilist/`, `/cache/kitsu/`, `/cache/jikan/`, `/cache/wikidata/`, prévias de busca em `/cache/engine-preview/` e o cache HTTP do motor no **banco** (`MetadataCacheEntry`) — derivadas/regeneráveis, mas mantenha `/cache` compartilhado entre API e worker. A fila do motor (`nexora-metadata-engine`) é consumida pela **própria API**.
4. **Via única: build local desta árvore** — a imagem `ghcr.io/abacaximoon/nexora:v0.2.8` **não foi publicada** (sem tag, sem GHCR). Confira `/api/health` (`version: 0.2.8`, `status: ok`) e o worker.
5. **Aviso de rollback**: **não reverta para versão anterior após usar o motor** — a 0.2.7 e anteriores não conhecem as tabelas novas, a fila `nexora-metadata-engine` nem as pastas de arte dos provedores sem chave. Reverter exige **restaurar backup consistente pré-upgrade em ambiente isolado, sem misturar filas**.

## Upgrade para a 0.2.7 (histórico; Dockge; sem migração nova — mas leia o aviso de volta)

A 0.2.7 **não trouxe migração de banco** (a última era `20270102000000_person_external_id`, da 0.2.6; a de 0.2.8 é `20270103000000_metadata_engine`). Ainda assim:

1. **Backup consistente antes**: banco (`pg_dump`), volumes `config`/`postgres-data`/`redis-data`, conteúdo de `NEXORA_DATA_PATH` e o `.env` (mesmo checklist do upgrade da 0.2.6). **Não apague volumes.**
2. **Volta só a imagem NÃO é segura depois de usar o TVmaze** (mesmo sem migração): a 0.2.6 **não conhece o provedor TVmaze** — os jobs `METADATA` do TVmaze seriam **processados como TMDB** pela versão antiga e as artes em `/cache/tvmaze` **não são reconhecidas** por ela. Reverter exige **restaurar o estado pré-upgrade inteiro** (banco + volumes + cache + Redis) **em ambiente isolado, sem misturar filas** com a 0.2.7, e validar antes de voltar ao serviço.
3. **Via (a) build local**: código da tag `v0.2.7` → `docker compose up -d --build`. **Via (b) imagem pública**: aponte para `ghcr.io/abacaximoon/nexora:v0.2.7` (ou `:latest`), linux/amd64 — sem login. Ao converter de build para imagem pronta, **remova `build:` e as linhas `pull_policy:` dos dois serviços** (a API traz `${NEXORA_PULL_POLICY:-build}`, o worker `never`; mantê-los impede o pull da tag nova — ou defina `always` em ambos) e **ajuste/remova `NEXORA_PULL_POLICY` no `.env`**. **Se o seu Compose já era de imagem pronta `latest`**, basta conferir a tag desejada e usar **Update** no Dockge com o Compose revisado.
4. Confira `GET /api/health` (`version: 0.2.7`, `status: ok`), worker, catálogo e reprodução. **Consentimentos TVmaze/TMDB vêm desligados** após o upgrade; TVmaze não usa credencial nem chave (nada a migrar no `/config`); a `tmdb.key` da 0.2.6 continua válida para o TMDB. **TMDB (opcional)**: configura-se no mesmo **Administração → Metadados**, por HTTPS/VPN, com as mesmas regras da 0.2.6.
5. **Episódios soltos** (novo no detalhe da série): a lista de candidatos exige **seleção manual** — nada vem pré-selecionado, **não há desfazer automático** (o agrupamento é ação explícita e, se precisa voltar atrás, restaure do backup) e **versões ambíguas são excluídas** da lista. Arquivos não são movidos; progresso/favoritos preservados.

## Upgrade para a 0.2.6 (histórico; Dockge; backup e preservação primeiro)

A 0.2.6 traz **uma migração aditiva** (`20270102000000_person_external_id`: `Person.externalId`,
nullable + índice único) aplicada **automaticamente pela API na subida**; nada é apagado e bancos
0.2.x (0.2.5) atualizam sem perda registrada em migração — e **a 0.2.6 já tem release pública** ([v0.2.6](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.6), tag `e322131`) **com imagens `ghcr.io/abacaximoon/nexora:v0.2.6`/`:latest` publicadas no GHCR público** (run 52453243396). Passos:

1. **Backup antes de qualquer troca**: `pg_dump` do banco `nexora`; volumes `config`,
   `postgres-data`, `redis-data`; conteúdo de `NEXORA_DATA_PATH` (`media`, `uploads`, `cache`,
   `transcode`, `backups`); **e o `.env` atual** (inclui as senhas e, se usada,
   `NEXORA_TMDB_CREDENTIAL`). Guarde backup e `.env` em local privado. **Não exclua stack nem
   volumes.** Teste a restauração em ambiente separado se for a primeira vez.
2. **Preserve as montagens** ao trocar o Compose: `/config` (contém `tmdb.key`, a chave local que
   cifra a credencial TMDB salva no painel — **perder o `/config` não perde o catálogo**, mas a
   credencial fica ilegível e precisará ser informada de novo), `/cache` compartilhado entre API e
   worker (artes locais `thumbnails/`, imagens do TMDB `tmdb/`, prévias de busca `tmdb-preview/` —
   tudo derivado: recria-se com Escanear/reprocessamento), e `media`/`uploads` sob
   `NEXORA_DATA_PATH`. API e worker devem usar a **mesma imagem**.
3. **Build local**: atualize o código para a tag `v0.2.6` e faça o build. **Imagem pronta (já publicada: `v0.2.6`/`:latest`)**: além de remover o bloco `build:`, **remova `pull_policy:` dos dois serviços** (a API traz `${NEXORA_PULL_POLICY:-build}`, o worker `never`; com isso o Compose não puxa tag nova — ou defina `always` em ambos) e **ajuste/remova `NEXORA_PULL_POLICY` no `.env`**; aponte API e worker para a **mesma** imagem `ghcr.io/abacaximoon/nexora:v0.2.6` (ou `:latest`, digest verificado `sha256:6e7abb…32d4b`). **Se o seu Compose já era de imagem pronta `latest`** (caminho prático da Beta 3), basta conferir que `latest` aponta para a 0.2.6 e fazer **Update** no Dockge com o Compose revisado.
4. Confira `GET /api/health` (`version: 0.2.6`, `status: ok`), o worker, o catálogo e a reprodução. A migração 0.2.5→0.2.6 (`Person.externalId`) foi **testada em banco sintético isolado, preservando os registros** (registro 29/12/2026; ver `TASKS.md`) — no seu servidor, siga o backup do passo 1 mesmo assim.
5. **TMDB (opcional)**: configure em Administração → Metadados (nome do painel desde a 0.2.7) **por HTTPS/VPN** (a credencial viaja no corpo da requisição), marque o consentimento, **teste com uma biblioteca pequena** e só depois dispare o reprocessamento do acervo (jobs `METADATA` na tela Processamento; progresso em lote). Sem credencial/consentimento, o produto continua 100% local. **Não há teste publicado com credencial TMDB real.**
6. **Rollback**: **não conte com reversão simples depois de rodar jobs `METADATA`** — a 0.2.5 não os entende. Reverter exige **restaurar o backup consistente prévio em ambiente isolado** (banco + volumes + dados juntos, **sem misturar filas/Redis** entre versões) e validar antes de voltar ao serviço.

## O botão Update do Dockge instala a Beta 3?

**Não por si só.** O Update busca as imagens indicadas no Compose atual e, se a stack estiver
ativa, reaplica a configuração. Ele **não baixa o código do Git** nem troca o arquivo Compose pela
versão da pré-release. Com o Compose oficial da tag (build local a partir do código), o Update
sozinho não instala a Beta 3 — siga os passos abaixo. Com o Compose apontando para a **imagem
pronta do GHCR privado** (sem `build:`), o Update puxa a tag `latest` e recria a stack: veja a
seção [Atualização pelo GHCR privado](#atualização-pelo-ghcr-privado-imagem-pronta). A release
`v0.2.0-beta.3` (pré-release criada quando o repositório era privado) não tem assets binários e foi editada para referir a imagem e o run da CI.

1. Antes de alterar a stack, confira no editor as entradas `image:`, `build:`, `ports:` e
   `volumes:`. Guarde o Compose e o `.env` atuais em local privado. Faça e verifique o
   [backup](#backup-ainda-sem-rotina-no-produto). Não exclua a stack nem os volumes.
2. Baixe o código **completo** da tag `v0.2.0-beta.3` em uma pasta separada. Para atualizar
   uma instalação existente, mantenha a identidade do projeto, o banco, as credenciais e as
   montagens originais. Não use os lançadores de avaliação limpa para isso.
3. Compare o `compose.yaml` novo com o da stack antes da troca. Na 0.1, leia a seção abaixo
   **antes** de iniciar a nova versão. O endereço padrão da Beta 3 é local: se o acesso era
   feito por outro computador, revise `NEXORA_BIND_ADDRESS` e as regras de acesso.
4. Com a configuração revisada e as escritas paradas, disponibilize o código da tag no contexto
   de build da stack. Use o procedimento de build do passo 4 da instalação. API e worker devem
   usar a mesma imagem. A API aplica as migrações na inicialização.
5. Confirme `version: 0.2.0-beta.3` e `status: ok` em `/api/health`, confira o worker, o
   catálogo, a reprodução e as pendências. Se aparecer o assistente inicial numa instalação já
   configurada, **não crie outra conta**: pare e confira o projeto e o volume do PostgreSQL.
   Se precisar voltar, valide a restauração do backup em um ambiente separado antes da troca.

## Atualização pelo GHCR privado (imagem pronta)

Com autorização explícita, a imagem da Beta 3 foi publicada inicialmente **somente** no pacote **privado** do GHCR do projeto (tags `v0.2.0-beta.3` e `latest`) pelo workflow manual `publish-ghcr-current.yml` — que exige `main`, confirmação, tag SemVer ≥ 0.2 e CI verde, e que constrói, inspeciona e sobe uma stack de teste antes de publicar ([run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)). Ainda em 28/12/2026, outra execução manual do mesmo workflow (run [52367134349](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52367134349)) publicou as duas tags no **pacote público** do projeto, com leitura anônima confirmada — há, portanto, uma via pública de imagem da Beta 3 sem login (registro conferido na release em 29/12/2026). Os demais pacotes do GHCR do projeto (histórico da 0.1) não foram alterados; a leitura anônima do pacote privado continua negada.

1. **Backup antes**: dump do banco, volumes `config`/`postgres-data`/`redis-data` e pastas de `NEXORA_DATA_PATH` ([rotina manual](#backup-ainda-sem-rotina-no-produto)). Não exclua stack nem volumes.
2. No host, autentique no GHCR: `docker login ghcr.io`, usando um token com escopo `read:packages` (as credenciais ficam no Docker do host; nunca no Compose nem no Git).
3. Use um Compose em que a `image:` da API e do worker aponte para o pacote **privado** do GHCR do projeto (tag `latest`), **sem** bloco `build:` e **sem** `pull_policy: build`/`never` (remova as linhas ou use `always` em ambos; ajuste `NEXORA_PULL_POLICY` no `.env` — o padrão do arquivo impede o pull). (o Compose oficial da tag continua o caminho de build local a partir do código).
4. No Dockge, **Update** puxa a `latest` e recria a stack — sem download de código do Git.
5. Preserve a identidade do projeto, os volumes e as montagens. Depois, confira em `http://127.0.0.1:8585/api/health` o `version` esperado e `status: ok`; valide worker, catálogo, reprodução e pendências.

Alternativa sem Dockge (workspace do usuário): edite o Compose da stack no arquivo em disco para o formato do passo 3, mantendo os mesmos volumes, e suba a stack de novo pelo Compose. Para reprodutibilidade, prefira a tag fixa `v0.2.0-beta.3` à `latest`. A atualização 0.1→0.2 **com dados reais** permanece sem teste — siga a seção abaixo quando for o seu caso.

## Atualizando de uma instalação 0.1.0

Com o mesmo projeto Compose e os mesmos nomes de volume, `config`, `postgres-data` e `redis-data`
podem ser reaproveitados. As migrações são aditivas. **Uploads, cache, transcode e backups deixaram de ser volumes nomeados**
e passam a ficar em `NEXORA_DATA_PATH`. Antes de subir a nova versão, com a stack parada, copie o
conteúdo do volume `nexora_uploads` para `<NEXORA_DATA_PATH>/uploads` e, se usado, o de
`nexora_backups` para `<NEXORA_DATA_PATH>/backups`. Sem copiar os uploads, envios pendentes e itens da Caixa de Entrada ficam sem
arquivo. Se a biblioteca usava `NEXORA_MEDIA_PATH`, preserve a montagem existente em `/media`
ou copie os arquivos para `<NEXORA_DATA_PATH>/media` sem remover os originais.
Por exemplo, `NEXORA_DATA_PATH=/HD/nexora` espera os vídeos em `/HD/nexora/media`,
não diretamente em `/HD/nexora`. Na
primeira subida após o setup a biblioteca de sistema **Não classificados** é criada sozinha em
pasta reservada (sem mover mídia existente), e nada em instalações anteriores é apagado.

## Endereços e primeiros passos

| Endereço | Descrição |
|---|---|
| `/` | Aplicação (SPA servida pela própria API) |
| `/api/docs` | Swagger UI (público por decisão atual: rede local/VPN) |
| `/api/openapi.json` | Documento OpenAPI |
| `/api/health` | Health pública (`ok`/`degraded`/`error`; 503 só sem banco) |

Após o setup: envie vídeos arrastando para o **cartão** de uma biblioteca ou pelo botão de envio —
o destino segue a prioridade cartão → biblioteca aberta → biblioteca padrão da conta →
**Não classificados**, e o modo automático organiza e importa sem exigir confiança mínima (casos
de conflito podem ir para a **Caixa de Entrada**; conteúdo repetido na biblioteca vira conflito "Possível
duplicata" ou é descartado, conforme a preferência da conta). O **Envio manual** manda direto para a
Caixa de Entrada quando você quer revisar antes. Ou grave os arquivos na pasta da biblioteca e
clique em **Escanear** em Administração → Gerenciar bibliotecas. Revise os pendentes em `/inbox` e
clique em **Salvar na biblioteca**.

## Volumes

| No contêiner | No host |
|---|---|
| `/media`, `/uploads`, `/cache`, `/transcode`, `/backups` | `<NEXORA_DATA_PATH>/<mesmo nome>`, criadas automaticamente |
| `/config`, `postgres-data`, `redis-data` | Volumes nomeados do Docker |

Garanta que `NEXORA_DATA_PATH` esteja no disco certo: se um HD estiver desmontado, o Docker cria
pastas vazias no caminho. Sob as raízes de mídia, pastas de nome `.nexora-...` são gerenciadas
(biblioteca de sistema e pastas de organização): os scans das demais bibliotecas as ignoram e o
produto não permite usá-las como pasta manual — não as edite à mão.

**`/cache` guarda as artes geradas e baixadas**: desde a 0.2.5, miniaturas/capas extraídas dos próprios
vídeos pelo worker, em `/cache/thumbnails/<uuid>.jpg`; **desde a 0.2.6, imagens do TMDB** e, **desde a
0.2.7, imagens do TVmaze** — definitivas em `/cache/tmdb/<sha256-32>.jpg` e `/cache/tvmaze/<hash>.jpg`
(compartilhadas entre obras, baixadas pelo servidor e servidas pela rota autenticada `/api/artwork/:id`);
prévias dos resultados de busca em `/cache/tmdb-preview/` e `/cache/tvmaze-preview/` (expiram em 7 dias);
**desde a 0.2.8, imagens dos provedores do motor sem chave** em `/cache/anilist/`, `/cache/kitsu/`,
`/cache/jikan/` e `/cache/wikidata/` (mesma via autenticada) e prévias em `/cache/engine-preview/`
(limpeza a cargo do motor), com o cache HTTP do motor guardado **no banco** (`MetadataCacheEntry`).
É dado **derivado e regenerável** — esvaziar a pasta não perde nada do acervo: as artes locais voltam
quando o **Escanear** reprocessar as obras, e as dos provedores são **re-baixadas** pelo vínculo/atualização
(mudança de conteúdo também reenfileira). Bibliotecas indexadas **antes** da 0.2.5 só ganham
miniaturas depois de um **Escanear**. A limpeza horária do worker apaga do cache apenas imagens
órfãs geradas pelo próprio Nexora (mais de 1 h sem referência no banco).

## Permissões

O processo roda como `PUID:PGID` (padrão 1000:1000). O entrypoint ajusta a posse de `/config`,
`/transcode`, `/uploads` e `/backups`; `/cache` recebe **`chown -R`** na subida porque só contém
dados derivados e regeneráveis (as miniaturas geradas) — assim os arquivos existentes acompanham uma
troca de `PUID`/`PGID` (a falha nesse `chown` não impede o início: o worker pode estar trocando um
temporário naquele instante). Em `/media`, só muda o dono quando a pasta está
vazia e pertence a root (recém-criada pelo Docker); bibliotecas existentes não são tocadas e
precisam dar permissão a `PUID:PGID`. Para somente leitura, acrescente `:ro` ao volume; o local
aparecerá como `READ_ONLY`.

## Proxy reverso e login

Configure `TRUST_PROXY` com o número de proxies na frente do Nexora (normalmente `1`). Com `0`
atrás de um proxy, todos os clientes compartilham o IP dele e o mesmo limite de tentativas de
login. Um número maior que o real permite ao cliente forjar o IP.

Uma conta é bloqueada progressivamente: 5 falhas, 1 min; 8, 5 min; 11 ou mais, 15 min. O contador
zera no login bem-sucedido ou quando um administrador redefine a senha. `ARGON2_CONCURRENCY`
(padrão 2) limita a RAM usada por logins simultâneos (64 MiB cada).

## Worker

`nexora-worker` usa a mesma imagem e sobe por padrão. Ele analisa uploads (FFprobe), organiza,
indexa pastas, **gera as artes dos vídeos** (job `THUMBNAIL` com FFmpeg, gravando em
`/cache/thumbnails`; prioridade baixa na fila para não atrasar envios e scans) e faz a limpeza
(uploads expirados, temporários `.tmp` com mais de 24 h, jobs encerrados há mais de
`NEXORA_JOB_RETENTION_DAYS` dias e miniaturas órfãs do cache com mais de 1 h). Compartilha `/uploads`,
`/media` e `/cache` com a API. Sem o worker, os uploads ficam em "processando" até ele voltar (a fila
é persistente) e as artes novas deixam de ser geradas (a interface segue funcionando com o
fallback).

Execute **uma** instância da API: as travas de upload e da caixa de entrada ficam em memória. Desde a 0.2.6, os **jobs de TMDB (`METADATA`)** — por obra e em lote — são consumidos pela **fila da própria API** (que recupera pendentes na subida), não pelo worker; o worker segue com importação/scan/miniaturas/limpeza, e a limpeza das prévias do TMDB (> 7 dias) é da API. Desde a **0.2.8**, os **jobs do motor de metadados** (fila própria `nexora-metadata-engine`, `engine:'v2'`) também são da **API** — inclusive a manutenção horária (republicar jobs, liberar `PENDING` órfão, expurgar cache >30 dias/>200 MB e prévias >7 dias, atualizar vinculados antigos); o worker não consome essa fila.

## Uploads

| Pasta em `/uploads` | Conteúdo | Retenção |
|---|---|---|
| `.partial` | Envios em andamento | Apagados ao expirar (`NEXORA_UPLOAD_EXPIRY_DAYS`) ou cancelar |
| `.incoming` | Recebidos aguardando importação ou revisão | Mantidos até importar ou ignorar |
| `.trash` | Itens ignorados na caixa de entrada | **Nunca apagados automaticamente**; limpe manualmente |

`/uploads` e `/media` são montagens diferentes, então importar **copia** o arquivo e depois remove
o original: durante a cópia é preciso espaço para os dois. Se o conteúdo já existir na biblioteca
de destino, a política da conta decide: **revisar** mantém o arquivo em `.incoming` com conflito
marcado na Caixa de Entrada; **descartar** remove apenas o temporário daquele envio, e só depois de
confirmado no banco.

Atrás de um proxy reverso, libere corpos grandes (ex.: nginx `client_max_body_size 0;`,
`proxy_request_buffering off;`) e aumente os timeouts.

O envio exige `Content-Length` (sem `chunked`). `NEXORA_UPLOAD_RESERVE_BYTES` (padrão 512 MiB) é o
espaço que os uploads nunca consomem; sem folga, a API responde 507 e o envio pode ser retomado.
As pastas sob `NEXORA_DATA_PATH`, `postgres-data` e `redis-data` normalmente ficam no mesmo disco do host:
dimensione a reserva para o banco continuar gravando. A reserva não cobre a cópia para `/media`.

`NEXORA_REQUEST_TIMEOUT_SECONDS` (padrão 6 h) limita o tempo para receber uma requisição; um envio
que passe disso é interrompido e retomado do ponto em que parou. Retomar após recarregar a página
exige reselecionar o arquivo (a sessão tus no servidor continua; o `File` do navegador não persiste).

## Armazenamento removível ou em rede

Se o sistema de arquivos de um local mudar e nenhum arquivo conhecido estiver lá (NAS ou disco
desmontado), o local fica `UNAVAILABLE`, nada é marcado como ausente e nada é gravado nele. A
detecção olha a pasta do local: cadastre o próprio ponto de montagem, não a pasta acima dele.

Duas bibliotecas não podem usar a mesma pasta, nem uma dentro da outra, no mesmo local.

## Backup (ainda sem rotina no produto)

Não existe rota, job nem UI de backup/restauração (a pasta `/backups` sob `NEXORA_DATA_PATH` e a
tabela `Backup` são preparados para o futuro). Para proteger dados manualmente, copie:

- o dump do PostgreSQL (`pg_dump` do banco `nexora`);
- o conteúdo de Redis (AOF em `redis-data`) para o estado das filas;
- o volume nomeado `config` e as pastas de `NEXORA_DATA_PATH` (sobretudo `uploads`);
- a pasta da mídia em si (a fonte da verdade dos arquivos, em `NEXORA_DATA_PATH/media`).

## Limitações atuais

- Uma única instância da API (travas em memória).
- Sem transcodificação, remux ou HLS: só reprodução direta.
- Sem exclusão de obras nem lixeira de mídia; `.trash` de uploads é limpo manualmente.
- Conversão SRT→VTT acontece em memória, com teto de 10 MiB por legenda.
- Em destinos sem hardlink (exFAT, alguns SMB), a publicação usa renomeação com trava.
- A atualização da stack com volumes de uma versão anterior **não foi testada em Docker/Dockge**.
