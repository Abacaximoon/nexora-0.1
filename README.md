# Nexora

> ## Nexora **v0.2.6** — publicado em 29/12/2026
> Release no GitHub **[v0.2.6](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.6)** (marcada **Latest**, tag = `e322131`) **e imagens no GHCR público** `ghcr.io/abacaximoon/nexora:v0.2.6`/`:latest` (linux/amd64; verificação anônima confirmou as duas tags com o mesmo digest `sha256:6e7abb…32d4b`; publicação — run [52453243396](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52453243396): inspeção, smoke e stack isolada no runner). **CI da árvore publicada: verde** (run [52452394806](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52452394806): **296 verificações de integração com TMDB simulado**, **19 E2E**, auditoria de produção sem críticas). Novidades: **metadados do TMDB com credencial pessoal** (consentimento explícito), migração aditiva `Person.externalId`, atribuição oficial ao TMDB com **logo local** (sem busca em runtime). · [CHANGELOG](CHANGELOG.md)
> A versão anterior, **v0.2.5**, continua disponível pelo código `ba0e9ac` e pela imagem `ghcr.io/abacaximoon/nexora:v0.2.5`. A tag `latest` já aponta para a **v0.2.6**.
> Projeto pré-1.0 em desenvolvimento: funcionalidades podem mudar. **A integração TMDB foi validada com servidor TMDB simulado; nunca foi testada com credencial real nem no servidor do usuário** — faça um teste pequeno antes de reprocessar o acervo inteiro.

O Nexora é um servidor pessoal de filmes, séries e vídeos. Você guarda os arquivos no seu próprio servidor e usa o navegador para organizar a biblioteca, assistir e continuar de onde parou. Desde a 0.2.6, o Nexora pode **completar capa, sinopse, ano, elenco e avaliação da comunidade a partir do TMDB**, usando **a sua própria credencial** e só depois do seu consentimento explícito. As duas interfaces (**Minimalista** e **Beta**, hoje com o mesmo desenho) continuam compartilhando a mesma API.

**compose.yaml** (instalação única) · [Guia de instalação](docs/DOCKER.md) · [CHANGELOG](CHANGELOG.md)

## Novidades da v0.2.6

- **TMDB pessoal**: capas, fundos, sinopses, títulos de temporada/episódio, elenco (ator/diretor/roteirista) e **avaliação da comunidade** (média 0–10 e nº de votos), em pt-BR, buscados no TMDB com **credencial da sua conta** (token de leitura v4 ou chave v3).
- **Consentimento é obrigatório**: nada sai do seu servidor para o TMDB sem você autorizar em **Administração → TMDB**; há opção de enriquecer automaticamente **novos** envios e um **reprocessamento em lote** do acervo (com progresso), além de **correção manual** obra a obra (buscar, vincular, atualizar, desvincular).
- **Privacidade mínima**: o Nexora envia ao TMDB somente **título, ano e identificadores das obras** — nunca caminhos, nomes de usuário ou os vídeos. As imagens voltam para o **seu cache** (`/cache/tmdb`) e são servidas pela própria API; nada é baixado do TMDB em runtime pelo navegador.
- **Atribuição oficial**: aviso em inglês exigido pelo TMDB, com **logo empacotado localmente** e link, na área "Sobre/Créditos", discretamente abaixo da marca Nexora.
- **Migração aditiva** `20270102000000_person_external_id` (adiciona `Person.externalId`, único, para não duplicar pessoas entre provedor e catálogo). Nenhuma tabela é apagada; upgrade de 0.2.x não perde dados.
- Continua valendo tudo da 0.2.5: artes geradas dos próprios vídeos, interface unificada (Beta = Minimalista) e o modo de teste do assistente (avisos abaixo).

## Como configurar o TMDB (painel)

1. Crie uma conta no TMDB e gere um **token de leitura (v4)** ou uma **chave de API (v3)** — o painel tem o link "Obter credencial no TMDB". A credencial é **pessoal sua**; o Nexora não a repõe nem a exibe de volta (a API mostra apenas origem e tipo).
2. Abra a administração em **Administração → TMDB** (exige `settings.manage`) **por HTTPS/VPN** — nunca por HTTP puro em rede não confiável, pois a credencial trafega no corpo da requisição.
3. Salve a credencial. Alternativa sem painel: defina `NEXORA_TMDB_CREDENTIAL` no `.env` antes de subir (com o env ativo, o painel não troca nem remove).
4. Marque **"Autorizo o envio de dados ao TMDB"** (leia o texto de privacidade na tela). O enriquecimento automático de novos envios (`autoEnrich`) só pode ser ligado **depois** do consentimento; desmarcar o consentimento desliga o automático.
5. Clique em **Testar** (confirma conexão) e então em **Reprocessar acervo** — job em lote com progresso (inclui "Não classificados"; sem "atualizar existentes", só vincula o que ainda não está). Acompanhe em **Processamento** (jobs `METADATA`).
6. Para erros do vínculo automático ("Possível duplicata" de título), abra a obra e use **Procurar no TMDB → vincular** (a série só aceita série; filme só aceita filme) ou **Desvincular** — desvincular remove os dados do TMDB e **restaura os valores anteriores**; suas edições manuais (`lockedFields`) nunca são sobrescritas.

## Como atualizar (Dockge) com segurança

- **Backup consistente antes de tudo**: `pg_dump` do banco `nexora`, volumes `config`/`postgres-data`/`redis-data`, conteúdo de `NEXORA_DATA_PATH` (`media`, `uploads`, `cache`, `transcode`, `backups`) **e o `.env` atual** (senha do banco e, se usada, `NEXORA_TMDB_CREDENTIAL`). Guarde `.env` e backup em local privado. **Não apague volumes** — a migração `Person.externalId` é aditiva e roda sozinha na subida da API (testada em banco sintético isolado, preservando registros).
- **Preserve os caminhos montados**: `/config` (contém a chave local `tmdb.key` que cifra a credencial salva no painel — **sem ela, será preciso informar a credencial de novo**), `/cache` compartilhado entre API e worker (artes locais em `thumbnails/`, imagens do TMDB em `tmdb/`, prévias de busca em `tmdb-preview/` — tudo derivado e regenerável), e `media`/`uploads` sob `NEXORA_DATA_PATH`.
- **Build local (via oficial da tag)**: coloque o código 0.2.6 no servidor e faça o build. **Imagem pronta** (publicada em 29/12/2026: `ghcr.io/abacaximoon/nexora:v0.2.6`/`:latest`): ao converter o Compose de build, além de remover `build:`, **remova `pull_policy:` dos dois serviços** (a API traz `${NEXORA_PULL_POLICY:-build}`, o worker `never` — mantê-los impede o pull da tag nova; ou defina `always` em ambos) e **ajuste/remova `NEXORA_PULL_POLICY` no `.env`**, apontando API e worker para a **mesma** imagem. **Se o seu Compose já era de imagem pronta `:latest`** (via Beta 3), basta conferir que `latest` aponta para a 0.2.6 e usar **Update** no Dockge. Depois confira `/api/health` (`version: 0.2.6`, `status: ok`) e o worker. Passo a passo completo: [docs/DOCKER.md](docs/DOCKER.md).
- **Sem promessa de rollback simples após rodar jobs `METADATA` (TMDB)**: a 0.2.5 não os entende — reverter exige restaurar o backup prévio em ambiente **isolado, sem misturar filas/Redis** entre versões, e validar antes de voltar ao serviço.

## O que já dá para fazer

- Criar contas e escolher quem pode acessar cada biblioteca (papéis + permissões).
- Assistir com **Direct Play** (HTTP Range), legendas externas SRT/VTT, progresso e histórico por usuário; episódio seguinte sugerido automaticamente.
- **Miniaturas, capas e fundos gerados a partir dos seus próprios vídeos** (FFmpeg) — e, desde a 0.2.6, **artes e textos do TMDB** no seu cache autenticado: pôster (480×720), fundo (1280×720), quadro real do episódio (`stillUrl`), capas de temporada e fotos do elenco.
- Importar pastas existentes ou enviar vídeos pelo navegador (tus, com pausa e retomada; o painel de transferências acompanha até 500 envios, 200 guardados no navegador).
- Enviar arrastando com destino previsível (cartão → biblioteca aberta → padrão → Não classificados); duplicados viram conflito na **Caixa de Entrada** ou são descartados, conforme a preferência.
- Revisar pendências na **Caixa de Entrada**, **mover obras entre bibliotecas** e editar ano/classificação/sinopse **em lote** (até 500 por operação).
- Buscar, favoritar, manter lista pessoal, acompanhar histórico — agora com **avaliação da comunidade (TMDB)** e **elenco** na página da obra.
- Escolher a interface (Minimalista/Beta — mesmo desenho hoje) e a cor de destaque; padrão global em Administração → Aparência; metadados do TMDB em Administração → TMDB.
- Acompanhar armazenamento, sessões e processamento no painel administrativo, com os jobs `METADATA` do reprocessamento do TMDB.

## Requisitos

- **Instalação com Docker:** Docker + Compose v2 (ou Dockge) em Linux (ou Docker Desktop), porta 8585 livre (publicada **só no próprio servidor** por padrão) e disco para `NEXORA_DATA_PATH`. FFmpeg/FFprobe já vão na imagem. Vias: **(a) imagem do GHCR público** `ghcr.io/abacaximoon/nexora:v0.2.6`/`:latest` (linux/amd64, publicada em 29/12/2026 com inspeção, smoke e stack isolada validadas no runner; leitura anônima confirmada; sem login) ou **(b) build local** com o `compose.yaml` desta árvore (`nexora:0.2.6`, a via oficial da tag). Para TMDB: acesso de saída para `api.themoviedb.org` e `image.tmdb.org` quando o consentimento estiver ativo (sem rede/credencial, o app segue 100% local).
- **Desenvolvimento local:** Node.js ≥ 24, PostgreSQL ≥ 12 (17 é o usado no Compose), Redis ≥ 7 e FFmpeg/FFprobe no PATH. Detalhes em [DEVELOPMENT.md](DEVELOPMENT.md).

## Instalar (Docker / Dockge) — exemplo

1. Obtenha o código: baixe a release v0.2.6 quando publicada (ou clone/checkout a `main`). A imagem é compilada localmente a partir dele.
2. Crie o `.env` ao lado do `compose.yaml` com `POSTGRES_PASSWORD` e `REDIS_PASSWORD` (ou `node scripts/generate-env.mjs`). Opcional: `NEXORA_TMDB_CREDENTIAL` (senão, informe pelo painel).
3. `docker compose up -d --build`. Acesse `http://127.0.0.1:8585` no próprio servidor. Mantenha o endereço local padrão durante a configuração inicial.
4. Conclua o **assistente de instalação** (rápido com 4 etapas ou avançado com 11). A primeira pessoa a terminar vira administradora. O botão **"Pular configuração (modo de teste)"** vem **desligado** no Compose (`NEXORA_SETUP_SKIP:-false`).
5. Para metadados externos: **Administração → TMDB** → credencial → consentimento → testar → reprocessar (seção acima). Sem consentimento, nada sai da máquina.

## Rodar sem Docker (desenvolvimento) — exemplo

```sh
npm install && node scripts/generate-env.mjs
npm run prisma:migrate && npm run dev:api &   # API em http://localhost:8585
npm run dev:worker                            # em outro terminal
npm run dev -w @nexora/web                    # Vite em http://localhost:5173 (proxy /api)
```

Fora de produção, o assistente pode exibir o **"Pular configuração (modo de teste)"** — veja os avisos abaixo. Os perfis do `scripts/local-beta.mjs` já sobem nesse modo.

## Como testar

1. Confirme `GET /api/health`: `status: ok` e `version: 0.2.6`; rode o assistente (ou pule em teste local isolado).
2. **Sem credencial/consentimento**: nada muda em relação à 0.2.5 — TMDB desligado, `ready` ausente/false na UI, botão de reprocessar bloqueado (409 `TMDB_NOT_READY`).
3. **Com TMDB**: configure pelo painel em HTTPS/VPN, teste com **uma biblioteca pequena** antes do lote; confira vínculo (`MATCHED`), duplicata ambígua (`AMBIGUOUS` → corrigir manualmente), capa/fundo/elenco/avaliação na obra, jobs `METADATA` em Processamento e cache `/cache/tmdb`. Desmarque o consentimento e confirme que as chamadas param.
4. Suítes: `npm run lint` (0/0), `npm run typecheck`, `npm test` (**579 testes passando + 1 ignorado** — caso de symlink no Windows; 22+66+220+65+157+49) e `npm run test:e2e` (Chromium; app em execução e estado limpo — **19 principais + 2 rápidos + 1 do TMDB**, com API/worker reais e **só o TMDB simulado em loopback**). A **CI da árvore publicada passou** (run [52452394806](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52452394806): **integração 296/0 com TMDB simulado** — inclui série de 2005 em Não classificados e remake com troca manual — e **19 E2E**); **não há teste com credencial TMDB real**.
5. O que **não** está validado (teste no seu ambiente): subida real da stack em Docker/Dockge com dados, upgrade 0.1→0.2, TMDB com credencial real/limites do TMDB, Firefox/Safari, aparelho físico, HDR, leitor de tela, zoom 200% e acervos grandes.

## Avisos sobre o "Pular configuração (modo de teste)"

- **Exclusivo para desenvolvimento/testes.** Um clique cria um administrador de testes (`admin@nexora.local`, com senha forte exibida **uma única vez**) e a biblioteca **Não classificados**.
- Fora de produção o botão aparece por padrão; em **produção/Docker vem desligado** (`NEXORA_SETUP_SKIP:-false`) e só aparece com `NEXORA_SETUP_SKIP=true` no `.env`.
- **Nunca habilite em servidor exposto:** com o modo ativo antes do setup, **qualquer visitante pode criar um administrador**.

## Limitações conhecidas

- **Use apenas em rede de confiança** (bind padrão só no próprio servidor). Auditoria em 29/12/2026 (árvore publicada 0.2.5): produção com 7 alertas (4 altos, 3 moderados, sem críticas); relatório completo com 12 (2 críticos, 6 altos, 4 moderadas — Prisma CLI/BullMQ/Vitest). A CI bloqueia apenas críticas de produção; a etapa completa não bloqueia.
- **TMDB**: depende de **credencial pessoal** e **consentimento**; foi exercitado apenas contra **servidor TMDB simulado** em testes de integração — comportamento com a API real (limites, indisponibilidade) não foi validado. Busca sem correspondência vira `AMBIGUOUS`/`NOT_FOUND` e exige correção manual. Não há AniList, busca automática por coleções, nem sincronização periódica (o `refresh` é manual, por obra ou lote).
- As imagens do TMDB ficam **no seu cache** (`/cache/tmdb`, servidas pela rota autenticada `/api/artwork/:id`; prévias de busca em `/cache/tmdb-preview`, expiram em 7 dias). Esvaziar o cache não perde o catálogo — o Nexora re-baixa quando necessário. Artes locais (0.2.5) seguem regeneráveis pelo **Escanear**.
- **Sem transcodificação/remux/HLS**: só Direct Play; MKV/HEVC podem não tocar. O assistente e a interface informam isso.
- Sem troca de faixa de áudio incorporada e sem capítulos na UI do player; pôster é recorte central (pode cortar laterais); HDR não testado.
- **Beta e Minimalista são hoje a mesma interface** (`uiVariant` persistido; diferenciação visual pode voltar em iterações futuras). É software pré-1.0 em evolução.
- Sem backup/restauração automatizado (rotina manual em [docs/DOCKER.md](docs/DOCKER.md)), sem salas sincronizadas/WebSocket (polling), sem controle parental, 2FA, notificações e apps de TV.
- **Execute uma única instância da API** (travas de upload/Inbox em memória). Retomar upload após recarregar a página exige reselecionar o arquivo.
- A atualização da stack em Docker/Dockge com dados de uma instalação anterior **não foi validada**; a verificação da publicação 0.2.5 (camadas, smoke, stack isolada) rodou no runner, não em servidor real.
- Testes E2E cobrem Chromium; Safari/Firefox, aparelho real, leitor de tela e zoom 200% não foram validados.
- O repositório é público, mas **ainda não tem licença de distribuição definida** — a publicação não concede direitos de redistribuição; a escolha cabe ao mantenedor. Os termos do TMDB (atribuição exibida, uso da API pela sua conta) são responsabilidade de quem configura a credencial.

## Documentação

- [docs/DOCKER.md](docs/DOCKER.md) — instalação, upgrade 0.1→0.2, backup | [docs/API.md](docs/API.md) — endpoints (inclui TMDB)
- [ARCHITECTURE.md](ARCHITECTURE.md) — arquitetura e fluxos reais | [DEVELOPMENT.md](DEVELOPMENT.md) — ambiente e comandos
- [TASKS.md](TASKS.md) — status detalhado | [ROADMAP.md](ROADMAP.md) — fases | [CHANGELOG.md](CHANGELOG.md) — histórico
- [SECURITY.md](SECURITY.md) — modelo de segurança | [docs/LICENSES.md](docs/LICENSES.md) — licenças de dependências
- [AGENTS.md](AGENTS.md) — convenções para agentes | [CONTRIBUTING.md](CONTRIBUTING.md) — contribuição
