# Nexora

> ## Nexora **v0.2.8** — metadados automáticos **sem chave**: AniList, Jikan, Kitsu e Wikidata/Wikipédia
> **0.2.8 não publicada** (sem release no GitHub, sem imagem no GHCR): instale com o `compose.yaml` **desta árvore** (build local `nexora:0.2.8`) · [CHANGELOG](CHANGELOG.md) · [Guia de instalação](docs/DOCKER.md)
> Na 0.2.8: **motor de metadados multi-provedor sem cadastro nem chave** — animes via **AniList → Jikan → Kitsu** e filmes/séries via **Wikidata + Wikipédia**, com **autorização única no assistente** (privacidade: só título/ano/ids; sem consentimento nada sai), **identificação automática ao adicionar** (cadeia de temporadas de anime, agrupar × separar), **"Corrigir identificação"** por obra (sugestões, busca manual, histórico com restaurar, desvincular), **miniaturas FFmpeg que evitam abertura/créditos** e painel **Administração → Metadados e provedores**; **TMDB e TVmaze seguem opcionais**, com credencial/consentimento próprios. A linha anterior, **v0.2.7** ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7)), trouxe o TVmaze para séries sem chave e os episódios soltos; **v0.2.6** ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.6)), o TMDB com credencial pessoal; **v0.2.5** ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5)), as artes dos próprios vídeos.
> Projeto pré-1.0 em desenvolvimento: funcionalidades podem mudar. **Nenhum dado sai do servidor sem você autorizar** (consentimentos independentes). A suíte de integração/E2E do motor exercitou **provedores simulados em loopback**; AniList, Kitsu e Wikidata/Wikipédia também foram consultados **ao vivo** deste servidor — **Jikan e TMDB contra o serviço real não foram validados**; teste primeiro com uma biblioteca pequena.

O Nexora é um servidor pessoal de filmes, séries e vídeos. Você guarda os arquivos no seu próprio servidor e usa o navegador para organizar a biblioteca, assistir e continuar de onde parou. Com a sua autorização, o Nexora pode **identificar obras e completar capa, sinopse, temporadas, episódios, elenco e avaliação** com **provedores públicos sem chave** (AniList/Jikan/Kitsu para animes; Wikidata/Wikipédia para filmes e séries) — ou, opcionalmente, com **TMDB** (credencial própria) e **TVmaze** (sem chave), cada um com consentimento próprio. **Só depois do seu consentimento explícito** — sem ele, nada sai do servidor. As duas interfaces (**Minimalista** e **Beta**, hoje com o mesmo desenho) compartilham a mesma API.

**compose.yaml** (instalação única) · [Guia de instalação](docs/DOCKER.md) · [CHANGELOG](CHANGELOG.md)

## Novidades da v0.2.8

- **Motor de metadados multi-provedor sem chave**: animes por **AniList → Jikan → Kitsu** (capa/banner, títulos romaji/inglês/nativo/sinônimos, sinopse, gêneros, estúdios, nota, relações, trailer, próximo episódio, imagens de episódios) e filmes/séries por **Wikidata + Wikipédia** (títulos pt/en, resumo, ano/datas, duração, gêneros, países, direção, elenco até 12, produtores, emissora, ids IMDb/TMDB, pôster, status de série). **Nenhum exige cadastro, chave, `.env` ou configuração pós-Docker.**
- **Autorização única no assistente** ("Identificação automática de mídias") — "Permitir identificação automática" / "Continuar sem compartilhar", **sem pré-seleção**; mudável em **Administração → Metadados e provedores**. **Envio só de título/ano/temporada/episódio/ids**; nunca arquivos, trechos, caminhos, credenciais ou dados pessoais. **Sem consentimento nenhuma consulta sai** (409 `METADATA_CONSENT_REQUIRED`). Hosts fixos, allowlist de imagens, rate limit por provedor (429 com `Retry-After`), cache persistente em banco com reserva offline e atribuição por provedor.
- **Identificação automática ao adicionar** (upload/arrastar/scan/Inbox): filmes e séries vão ao Wikidata + Wikipédia; animes vão à prioridade de animes. **Coexistência com TMDB/TVmaze**: o motor pula obras já vinculadas/pendentes nesses provedores; escolha manual pelo motor continua possível. **Nunca sobrescreve** campos travados/edições manuais; auto/refresh só preenchem vazios; ambíguo/baixa confiança **vira `AMBIGUOUS` com sugestões** (nunca decide sozinho).
- **Animes**: cadeia por relações PREQUEL/SEQUEL (TV/TV_SHORT/ONA, até 12 entradas), temporadas locais 1..N e numeração absoluta por offsets; **"Agrupar temporadas"** (padrão) × **"Separar em obras independentes"** (por configuração e por obra); OVAs/ONAs/especiais/filmes/side stories ficam como **relacionados**; fillers/recaps quando o provedor informa (Jikan).
- **"Corrigir identificação"** no menu de cada mídia e na obra: situação/sugestões, busca manual (título/ano/provedor), escolher resultado, agrupar × separar, atualizar/remover imagem de provedor, **regenerar miniatura**, histórico com **restaurar** e **desvincular** (restaura valores anteriores; `restore` traz snapshots do histórico).
- **Miniaturas FFmpeg inteligentes**: 6 candidatos entre 8–88% da duração, fora de abertura/créditos, rejeitando quadro quase preto/chapado/sem nitidez/créditos sobre preto — **prioridade de imagem**: provedor primário → suporte → imagem local → **miniatura FFmpeg** → fundo da série.
- **Administração → Metadados e provedores** (`settings.manage`): autorização, configurações (idioma pt-BR/en, imagens de episódios, miniaturas locais, pôsteres, banners, atualização automática, preservar alterações, cache, concorrência 1–4/Automático, agrupar temporadas), **provedores ativos e ordem de prioridade por tipo**, **Testar conexão**, **Identificar acervo novamente / Atualizar vinculados** e painel de saúde (identificadas/pendentes/sem correspondência, imagens ausentes, espaço do cache, erros). **Cards legados TVmaze/TMDB preservados abaixo.**
- **Instalação/atualização**: **0.2.8 não foi publicada** — sem tag no GitHub, sem imagem no GHCR (`ghcr.io/abacaximoon/nexora:v0.2.8` **não existe**). Use o `compose.yaml` desta árvore com **build local** (`nexora:0.2.8`). **Downgrade não é seguro após usar o motor**: versões anteriores não conhecem a migração `20270103000000_metadata_engine`, a fila `nexora-metadata-engine` nem as pastas de arte `anilist/`, `kitsu/`, `jikan/`, `wikidata/` — reverter exige restaurar **backup consistente pré-upgrade em isolamento**.

## Novidades da v0.2.7 (histórico)

- **TVmaze para séries — sem cadastro e sem chave** (consentimento próprio, separado do TMDB), **busca automática e em lote** (inclusive "Não classificados"), **distinção de remakes** por ano/data de estreia, **juntar episódios soltos à série** (seleção manual), **um provedor por obra** e painel único **Administração → Metadados** (TVmaze + TMDB opcional), com atribuição **"Dados e imagens: TVmaze" + CC BY-SA 4.0** e **sem migração de banco nova**. Linha publicada: [v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7) · imagem de referência `ghcr.io/abacaximoon/nexora:v0.2.7` (há `:latest`). Detalhes completos em [CHANGELOG](CHANGELOG.md).

## Guia simples: metadados (assistente → Administração → Metadados e provedores)

1. **Autorize no assistente**: o passo **"Identificação automática de mídias"** pergunta se você permite a identificação (lista os provedores e o que eles recebem). Escolha **"Permitir identificação automática"** ou **"Continuar sem compartilhar"** — nada é pré-selecionado. Dá para mudar depois em **Administração → Metadados e provedores**. **Sem essa autorização, nenhuma consulta sai da máquina.** (No fluxo rápido o passo não aparece; a autorização fica desligada e pode ser dada na Administração.)
2. **Administração → Metadados e provedores**: confira a autorização, ligue/desligue a **identificação automática**, ajuste idioma (pt-BR/en), imagens, **atualizar metadados automaticamente**, **preservar alterações manuais**, cache, concorrência e **prioridade de provedores por tipo**, e dispare **Testar conexão**, **Identificar acervo novamente** ou **Atualizar vinculados** (lote com progresso). **Nenhum provedor do motor exige chave, token ou `.env`.**
3. **Ao adicionar mídias** (upload/arrastar/scan/Inbox) com autorização + automático ligados: **filmes e séries** vão ao **Wikidata + Wikipédia**; **animes** (biblioteca ANIME ou dica `animeHint` no nome do arquivo) vão à cadeia **AniList → Jikan → Kitsu** (capa/banner, sinopse, gêneros, estúdios, nota, relações, trailer, próximo episódio, imagens de episódios; OVAs/especiais ficam como relacionados, não viram temporadas).
4. **"Corrigir identificação"** (menu de cada mídia e página da obra): confirme **sugestões**, faça **busca manual** (título/ano/provedor), **escolha o resultado**, **agrupe × separe** temporadas, **atualize imagens**, **regenerar miniatura**, **remover imagem de provedor** (cai para a reserva local), **restaure do histórico** ou **desvincule** (restaura valores anteriores). Ambíguo **nunca é decidido sozinho** (`AMBIGUOUS` + sugestões); edições manuais/campos travados **nunca são sobrescritos**.
5. **Miniaturas FFmpeg**: quando o provedor não tem imagem, o Nexora gera o quadro **representativo** do próprio vídeo (evita abertura, créditos, quadros escuros/chapados/desfocados). Prioridade da imagem de episódio: provedor primário → suporte → imagem local → **FFmpeg** → fundo da série.
6. **TMDB (filmes/séries, credencial pessoal) e TVmaze (séries, sem chave)** continuam **opcionais**, cada um com **seu próprio consentimento e credencial**, no mesmo painel, abaixo do motor. Obras já vinculadas/pendentes neles **não são tocadas** pelo automático do motor; a escolha manual pelo motor segue possível.

## Como atualizar (Dockge) com segurança

- **Backup consistente antes de tudo**: `pg_dump` do banco, volumes `config`/`postgres-data`/`redis-data`, conteúdo de `NEXORA_DATA_PATH` (`media`, `uploads`, `cache`, `transcode`, `backups`) **e o `.env` atual** (senhas e, se usada, `NEXORA_TMDB_CREDENTIAL`). Guarde tudo em local privado. **Não apague volumes.** As migrações pendentes são aditivas e rodam sozinhas na subida da API (na 0.2.8, `20270103000000_metadata_engine` cria as tabelas do motor sem apagar nada). **A autorização do motor e os consentimentos TVmaze/TMDB vêm desligados após o upgrade** — nada sai da máquina até você autorizar.
- **Preserve os caminhos montados**: `/config` (contém a chave local `tmdb.key` que cifra a credencial salva no painel — sem ela, será preciso informar a credencial de novo), `/cache` compartilhado entre API e worker (artes locais em `thumbnails/`, imagens dos provedores em `tmdb/`, `tvmaze/` e, desde a 0.2.8, `anilist/`, `kitsu/`, `jikan/`, `wikidata/`, prévias de busca em `*-preview/`/`engine-preview/` — tudo derivado e regenerável; o cache HTTP persistente do motor vive no banco) e `media`/`uploads` sob `NEXORA_DATA_PATH`.
- **Via de instalação da 0.2.8 (build local)**: a 0.2.8 **não foi publicada** — não há tag, release nem imagem `ghcr.io/abacaximoon/nexora:v0.2.8` (a que existe é a de versões anteriores). Use o `compose.yaml` **desta árvore**, que faz **build local** da imagem `nexora:0.2.8`, e confira `/api/health` (`version: 0.2.8`, `status: ok`) e o worker. Para versões **históricas**, seguem publicadas as imagens `v0.2.7` (há `:latest`), `v0.2.6` e `v0.2.5` no GHCR público — ao converter um Compose de build para imagem pronta, **remova `build:` e `pull_policy:` dos dois serviços** (a API traz `${NEXORA_PULL_POLICY:-build}`, o worker `never`) e ajuste `NEXORA_PULL_POLICY` no `.env`, apontando API e worker para a **mesma** imagem. Passo a passo completo: [docs/DOCKER.md](docs/DOCKER.md).
- **Rollback não é simples depois de usar os provedores**: voltar só a imagem para uma versão anterior **após usar o motor de metadados (0.2.8) não é seguro** — versões anteriores não conhecem as tabelas novas (`MetadataField`/`MetadataHistory`/`MetadataCacheEntry`), a fila `nexora-metadata-engine` nem as pastas de arte `anilist/`, `kitsu/`, `jikan/`, `wikidata/`; após usar só o TVmaze, a 0.2.6 também processaria seus jobs como TMDB. Reverter exige **restaurar o estado pré-upgrade inteiro** (banco + volumes + cache + Redis) em ambiente **isolado, sem misturar filas**, e validar antes de voltar ao serviço.

## O que já dá para fazer

- Criar contas e escolher quem pode acessar cada biblioteca (papéis + permissões).
- Assistir com **Direct Play** (HTTP Range), legendas externas SRT/VTT, progresso e histórico por usuário; episódio seguinte sugerido automaticamente.
- **Miniaturas, capas e fundos gerados a partir dos seus próprios vídeos** (FFmpeg) — e, com seu consentimento, **artes e textos dos provedores sem chave** (AniList/Jikan/Kitsu para animes; Wikidata/Wikipédia para filmes e séries) **e dos opcionais TMDB/TVmaze** no seu cache autenticado.
- Importar pastas existentes ou enviar vídeos pelo navegador (tus, com pausa e retomada).
- Enviar arrastando com destino previsível (cartão → biblioteca aberta → padrão → Não classificados); duplicados viram conflito na **Caixa de Entrada** ou são descartados, conforme a preferência.
- Revisar pendências na **Caixa de Entrada**, **mover obras entre bibliotecas**, editar ano/classificação/sinopse **em lote** e **juntar episódios soltos à série**.
- Buscar, favoritar, manter lista pessoal e acompanhar histórico — com **avaliação da comunidade** e **elenco** na página da obra (conforme o provedor ativado).
- Escolher a interface (Minimalista/Beta — mesmo desenho hoje) e a cor de destaque; padrão global em Administração → Aparência; metadados em **Administração → Metadados e provedores** (com os cards legados TVmaze/TMDB abaixo).
- Acompanhar armazenamento, sessões e processamento no painel administrativo, com os jobs `METADATA` por provedor (`provider: tmdb|tvmaze` e, desde a 0.2.8, os do motor `anilist|jikan|kitsu|wikidata`, fila própria `nexora-metadata-engine`).

## Requisitos

- **Instalação com Docker:** Docker + Compose v2 (ou Dockge) em Linux (ou Docker Desktop), porta 8585 livre (publicada **só no próprio servidor** por padrão) e disco para `NEXORA_DATA_PATH`. FFmpeg/FFprobe já vão na imagem. Para a **0.2.8** há uma via: **build local** com o `compose.yaml` desta árvore (imagem `nexora:0.2.8`) — **a 0.2.8 não foi publicada no GHCR**. Imagens públicas de versões históricas (`v0.2.7`/`:latest`, `v0.2.6`, `v0.2.5`) permanecem no registro. Para metadados: acesso de saída aos hosts fixos dos provedores — AniList (`graphql.anilist.co`), Jikan (`api.jikan.moe`), Kitsu (`kitsu.io`/`kitsu.app`), Wikidata/Wikipédia (`wikidata.org`/`*.wikipedia.org`) — **só depois da sua autorização**, além de `api.tvmaze.com`/`static.tvmaze.com` (TVmaze, consentimento próprio) e `api.themoviedb.org`/`image.tmdb.org` (TMDB, credencial + consentimento). Sem autorização/credencial, o app segue 100% local.
- **Desenvolvimento local:** Node.js ≥ 24, PostgreSQL ≥ 12 (17 é o usado no Compose), Redis ≥ 7 e FFmpeg/FFprobe no PATH. Detalhes em [DEVELOPMENT.md](DEVELOPMENT.md).

## Instalar (Docker / Dockge) — exemplo

1. Obtenha o código: a **0.2.8 não tem release publicada** — use esta árvore (a última release publicada de código é a [v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7), histórico). A imagem é compilada localmente a partir do código (`nexora:0.2.8`).
2. Crie o `.env` ao lado do `compose.yaml` com `POSTGRES_PASSWORD` e `REDIS_PASSWORD` (ou `node scripts/generate-env.mjs`). Opcional: `NEXORA_TMDB_CREDENTIAL` (senão, informe pelo painel). O **motor de metadados e o TVmaze não precisam de nada** — nem chave, nem `.env` — só de consentimento.
3. `docker compose up -d --build`. Acesse `http://127.0.0.1:8585` no próprio servidor. Mantenha o endereço local padrão durante a configuração inicial.
4. Conclua o **assistente de instalação** (rápido com 4 etapas ou avançado com 11; o avançado inclui o passo obrigatório **"Identificação automática de mídias"** — permitir ou continuar sem compartilhar). A primeira pessoa a terminar vira administradora. O botão **"Pular configuração (modo de teste)"** vem **desligado** no Compose (`NEXORA_SETUP_SKIP:-false`).
5. Para metadados: **Administração → Metadados e provedores** → confira a autorização, ajuste prioridades e dispare **Testar conexão** / **Identificar acervo novamente**; TVmaze (séries) e TMDB (opcional, com credencial) têm consentimento próprio nos cards abaixo (guia acima).

## Rodar sem Docker (desenvolvimento) — exemplo

```sh
npm install && node scripts/generate-env.mjs
npm run prisma:migrate && npm run dev:api &   # API em http://localhost:8585
npm run dev:worker                            # em outro terminal
npm run dev -w @nexora/web                    # Vite em http://localhost:5173 (proxy /api)
```

Fora de produção, o assistente pode exibir o **"Pular configuração (modo de teste)"** — veja os avisos abaixo. Os perfis do `scripts/local-beta.mjs` já sobem nesse modo.

## Como testar

1. Confirme `GET /api/health` (`status: ok`, `version: 0.2.8`) e rode o assistente (ou pule em teste local isolado).
2. **Sem autorização**: motor, TVmaze e TMDB desligados — identificar/reprocessar bloqueado (409 `METADATA_CONSENT_REQUIRED`/not-ready) e nada sai da máquina.
3. **Motor (sem chave)**: autorize, teste com uma biblioteca pequena e confira identificação de anime (AniList/Jikan/Kitsu) e de filme/série (Wikidata/Wikipédia), preenchimento só de campos vazios, ambíguo com sugestões (**nunca decide sozinho**), atribuição por provedor, **"Corrigir identificação"** (buscar/escolher/restaurar/desvincular) e as **miniaturas FFmpeg** como reserva. Desautorize e confirme que as consultas param.
4. **TVmaze (séries) e TMDB (opcional)**: mesmos fluxos da 0.2.6/0.2.7 (credencial do TMDB pelo painel em HTTPS/VPN; um provedor legado por obra — 409 até desvincular). O automático do motor **pula** obras legadas `PENDING`/`MATCHED`.
5. Suítes: `npm run lint`, `npm run typecheck`, `npm test` e `npm run test:e2e` (Chromium; app em execução e estado limpo) — a suíte cobre os fluxos do motor, TVmaze/TMDB com **provedores simulados em loopback**. Resultados e coberturas registradas: [TASKS.md](TASKS.md).
6. O que **não** está validado (teste no seu ambiente): subida real da stack com os seus dados, **Jikan** e **TMDB** contra os serviços reais (fora os pontos registrados em `TASKS.md`; AniList/Kitsu/Wikidata tiveram sondas reais pontuais), Firefox/Safari, aparelho físico, HDR, leitor de tela, zoom 200% e acervos grandes.

## Avisos sobre o "Pular configuração (modo de teste)"

- **Exclusivo para desenvolvimento/testes.** Um clique cria um administrador de testes (`admin@nexora.local`, com senha forte exibida **uma única vez**) e a biblioteca **Não classificados**.
- Fora de produção o botão aparece por padrão; em **produção/Docker vem desligado** (`NEXORA_SETUP_SKIP:-false`) e só aparece com `NEXORA_SETUP_SKIP=true` no `.env`.
- **Nunca habilite em servidor exposto:** com o modo ativo antes do setup concluído, **qualquer visitante pode criar um administrador**.

## Limitações conhecidas

- **Use apenas em rede de confiança** (bind padrão só no próprio servidor). `npm audit`: a produção não tem críticas; a cadeia de ferramentas de desenvolvimento tem alertas conhecidos (a CI bloqueia apenas críticas de produção; a etapa completa não bloqueia).
- **Metadados externos**: o **motor sem chave** (AniList/Jikan/Kitsu para animes; Wikidata/Wikipédia para filmes/séries, desde a 0.2.8) exige **autorização própria**; TVmaze exige **consentimento próprio** (não herda o do TMDB); TMDB exige **credencial + consentimento**. A identificação **pula obras legadas** (TMDB/TVmaze) `PENDING`/`MATCHED`. Nos testes, **servidores simulados em loopback**; AniList, Kitsu e Wikidata tiveram **sondas reais pontuais**; **Jikan e TMDB contra o serviço real não foram validados**. Busca sem correspondência vira `AMBIGUOUS`/`NOT_FOUND` e exige correção manual. **Não há** logotipo nem coleções (só obras relacionadas) nos provedores sem chave, nem sincronização periódica ampla (a atualização automática é contida: até 10 obras/hora, só vínculos >30 dias, reavaliação após 24 h; `refresh` é manual, por obra ou lote).
- **Textos podem vir em inglês** (dados de anime nos provedores sem chave; também do TVmaze); a avaliação do TVmaze não tem contagem de votos; **pôsteres da Wikipédia podem ser imagens não livres**; obras exibem a **atribuição do provedor** de onde vieram os dados (AniList; MyAnimeList via Jikan; Kitsu; Wikidata/Wikipédia com CC0/CC BY-SA 4.0; TVmaze com CC BY-SA 4.0 — links). As imagens dos provedores ficam **no seu cache** (rotas autenticadas; esvaziar não perde o catálogo — re-baixa/regenera quando necessário). Artes locais (FFmpeg) seguem a fonte padrão quando o provedor não tem imagem.
- **Sem transcodificação/remux/HLS**: só Direct Play; MKV/HEVC podem não tocar. Sem troca de faixa de áudio incorporada e sem capítulos na UI; pôster é recorte central; HDR não testado.
- **Beta e Minimalista são hoje a mesma interface** (`uiVariant` persistido; pode mudar — pré-1.0).
- Sem backup/restauração automatizado (rotina manual em [docs/DOCKER.md](docs/DOCKER.md)), sem salas sincronizadas/WebSocket (polling), sem controle parental, 2FA, notificações e apps de TV.
- **Execute uma única instância da API** (travas em memória). Retomar upload após recarregar a página exige reselecionar o arquivo.
- A atualização da stack em Docker/Dockge com dados de uma instalação anterior **não foi validada em servidor real**; a verificação das imagens publicadas rodou em ambiente isolado de CI. Registros por versão: [TASKS.md](TASKS.md).
- Testes E2E cobrem Chromium; Safari/Firefox, aparelho real, leitor de tela e zoom 200% não foram validados.
- O repositório é público, mas **não tem licença de distribuição definida** — a publicação não concede direitos de redistribuição; a escolha cabe ao mantenedor. Os termos do TMDB correm por quem configura a credencial; dados/imagens do **TVmaze** vêm sob **CC BY-SA 4.0** com atribuição exibida na UI.

## Documentação

- [docs/DOCKER.md](docs/DOCKER.md) — instalação, upgrades, backup | [docs/API.md](docs/API.md) — endpoints (motor de metadados sem chave, TMDB, TVmaze, episódios soltos)
- [ARCHITECTURE.md](ARCHITECTURE.md) — arquitetura e fluxos reais | [DEVELOPMENT.md](DEVELOPMENT.md) — ambiente e comandos
- [TASKS.md](TASKS.md) — status detalhado | [ROADMAP.md](ROADMAP.md) — fases | [CHANGELOG.md](CHANGELOG.md) — histórico
- [SECURITY.md](SECURITY.md) — modelo de segurança | [docs/LICENSES.md](docs/LICENSES.md) — licenças de dependências
- [AGENTS.md](AGENTS.md) — convenções para agentes | [CONTRIBUTING.md](CONTRIBUTING.md) — contribuição
