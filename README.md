# Nexora

> ## Nexora **v0.2.7** — TVmaze para séries, **sem chave**
> Release: **[v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7)** · Imagem de referência: `ghcr.io/abacaximoon/nexora:v0.2.7` · [CHANGELOG](CHANGELOG.md) · [Guia de instalação](docs/DOCKER.md)
> Na 0.2.7: **TVmaze para séries sem cadastro nem chave** (consentimento próprio, separado do TMDB), **busca automática e em lote** (inclusive "Não classificados"), **distinção de remakes** por ano/data de estreia, **juntar episódios soltos à série**, painel único **Administração → Metadados** (TVmaze + TMDB opcional) e **artes locais por FFmpeg preservadas**. A linha anterior, **v0.2.6** ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.6)), trouxe o TMDB com credencial pessoal; **v0.2.5** ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5)), as artes dos próprios vídeos.
> Projeto pré-1.0 em desenvolvimento: funcionalidades podem mudar. **Nenhum dado sai do servidor sem você autorizar** (consentimentos independentes). Os provedores foram exercitados em ambiente controlado (servidores simulados) — **o comportamento contra os serviços reais ainda não foi validado**; teste primeiro com uma biblioteca pequena.

O Nexora é um servidor pessoal de filmes, séries e vídeos. Você guarda os arquivos no seu próprio servidor e usa o navegador para organizar a biblioteca, assistir e continuar de onde parou. Com o TMDB e/ou o TVmaze ativados (opcionais), o Nexora pode **completar capa, sinopse, temporadas, episódios, elenco e avaliação** — usando credencial própria (TMDB) ou nenhuma (TVmaze) — e **só depois do seu consentimento explícito**. As duas interfaces (**Minimalista** e **Beta**, hoje com o mesmo desenho) compartilham a mesma API.

**compose.yaml** (instalação única) · [Guia de instalação](docs/DOCKER.md) · [CHANGELOG](CHANGELOG.md)

## Novidades da v0.2.7

- **TVmaze para séries — sem cadastro e sem chave**: sinopses, capas, temporadas/episódios e avaliação (sem contagem de votos, porque o TVmaze não informa). **Consentimento próprio, separado do TMDB** (não herda nada); em instalação nova e em upgrade vem **desligado**.
- **Busca automática e em lote**: séries novas podem ser buscadas sozinhas; o **reprocessamento do acervo** varre todas as bibliotecas, **inclusive "Não classificados"** (com progresso; `refresh` atualiza as já vinculadas).
- **Remakes e ambiguidade**: o vínculo manual ajusta **ano/data de estreia**; caso ambíguo **nunca é escolhido sozinho** — você decide.
- **Episódios soltos**: arquivos de episódio importados como "filme" podem ser **juntados à série** em ação explícita — **seleção manual, sem pré-seleção e sem desfazer automático**; versões ambíguas ficam fora da lista. Nada é movido no disco; progresso e favoritos são preservados. Arquivos parados na Caixa de Entrada só por nome não reconhecido entram no próximo **Escanear**.
- **Um provedor por obra**: série vinculada (ou pendente) em um provedor não é tocada pelo outro (desvincule antes); automático/lote **nunca** sobrescreve vínculo, edição manual ou campo travado. Série nova com os dois automáticos: **TMDB primeiro** (pt-BR); sem vínculo, **TVmaze** — que só preenche campos **vazios** (atenção: **textos podem vir em inglês**; gêneros são traduzidos).
- **Painel único Administração → Metadados**: TVmaze em primeiro plano, TMDB opcional abaixo — ambos exigem `settings.manage` e consentimento individual. **Atribuição visível**: obras com dados do TVmaze mostram sempre **"Dados e imagens: TVmaze"** + **CC BY-SA 4.0** com links.
- **Sem migração de banco nova**. **Artes locais por FFmpeg preservadas**: os provedores apenas completam; sem eles, o quadro do próprio vídeo continua a fonte de capas/miniaturas.

## Guia simples: metadados (Administração → Metadados)

1. **TVmaze (séries; sem chave)**: abra **Administração → Metadados**, marque **"Autorizo o envio de dados ao TVmaze"** (ao ativar, a busca de séries novas liga junto) e, se quiser, mantenha **buscar séries novas** ligado. O envio é só do **título da série** — nunca caminhos, usuários ou vídeos. Clique em **Testar conexão** e depois **Reprocessar acervo** (só séries; inclui Não classificados).
2. **Confirme onde precisa**: na série, os "Dados do TVmaze" permitem **buscar/vincular** (ajuste ano/estreia para acertar remakes), **atualizar** e **desvincular** (restaura valores anteriores; edições manuais nunca são sobrescritas).
3. **Episódios faltando**: se houver candidatos, o detalhe da série mostra **"N episódios soltos encontrados"** → **selecione manualmente** → ajuste temporada/episódio → **Juntar à série**.
4. **TMDB (opcional; melhor para português/filmes)**: gere na sua conta um **token de leitura v4** ou **chave v3** e salve no mesmo painel **por HTTPS/VPN** (a API nunca devolve o valor; `NEXORA_TMDB_CREDENTIAL` no `.env` tem precedência e não é editável pelo painel). Marque o **consentimento do TMDB** (independente do TVmaze), teste e reprocesse. Nada sai ao TMDB sem credencial **e** consentimento.

## Como atualizar (Dockge) com segurança

- **Backup consistente antes de tudo**: `pg_dump` do banco, volumes `config`/`postgres-data`/`redis-data`, conteúdo de `NEXORA_DATA_PATH` (`media`, `uploads`, `cache`, `transcode`, `backups`) **e o `.env` atual** (senhas e, se usada, `NEXORA_TMDB_CREDENTIAL`). Guarde tudo em local privado. **Não apague volumes.** As migrações pendentes são aditivas e rodam sozinhas na subida da API. **Os consentimentos TVmaze/TMDB vêm desligados após o upgrade** — nada sai da máquina até você autorizar.
- **Preserve os caminhos montados**: `/config` (contém a chave local `tmdb.key` que cifra a credencial salva no painel — sem ela, será preciso informar a credencial de novo), `/cache` compartilhado entre API e worker (artes locais em `thumbnails/`, imagens do TMDB em `tmdb/`, do TVmaze em `tvmaze/`, prévias de busca — tudo derivado e regenerável), e `media`/`uploads` sob `NEXORA_DATA_PATH`.
- **Duas vias de instalação**: **(a) build local** com o `compose.yaml` desta árvore (`nexora:0.2.7`, via oficial da tag) ou **(b) imagem de referência** `ghcr.io/abacaximoon/nexora:v0.2.7` (há também `:latest`), linux/amd64, sem login. Ao converter um Compose de build para imagem pronta, além de remover `build:`, **remova `pull_policy:` dos dois serviços** (a API traz `${NEXORA_PULL_POLICY:-build}`, o worker `never` — mantê-los impede o pull da tag nova; ou defina `always` em ambos) e **ajuste/remova `NEXORA_PULL_POLICY` no `.env`**, apontando API e worker para a **mesma** imagem. **Se o seu Compose já era de imagem pronta `:latest`**, basta conferir a tag e usar **Update** no Dockge. Depois confirme `/api/health` (`version: 0.2.7`, `status: ok`) e o worker. Passo a passo completo: [docs/DOCKER.md](docs/DOCKER.md).
- **Rollback não é simples depois de usar os provedores**: voltar só a imagem para uma versão anterior **após usar o TVmaze não é seguro** — versões anteriores processariam os jobs do TVmaze como TMDB e não reconhecem a arte em `tvmaze/`. Reverter exige **restaurar o estado pré-upgrade inteiro** (banco + volumes + cache + Redis) em ambiente **isolado, sem misturar filas**, e validar antes de voltar ao serviço.

## O que já dá para fazer

- Criar contas e escolher quem pode acessar cada biblioteca (papéis + permissões).
- Assistir com **Direct Play** (HTTP Range), legendas externas SRT/VTT, progresso e histórico por usuário; episódio seguinte sugerido automaticamente.
- **Miniaturas, capas e fundos gerados a partir dos seus próprios vídeos** (FFmpeg) — e, com seu consentimento, **artes e textos do TMDB e do TVmaze** no seu cache autenticado.
- Importar pastas existentes ou enviar vídeos pelo navegador (tus, com pausa e retomada).
- Enviar arrastando com destino previsível (cartão → biblioteca aberta → padrão → Não classificados); duplicados viram conflito na **Caixa de Entrada** ou são descartados, conforme a preferência.
- Revisar pendências na **Caixa de Entrada**, **mover obras entre bibliotecas**, editar ano/classificação/sinopse **em lote** e **juntar episódios soltos à série**.
- Buscar, favoritar, manter lista pessoal e acompanhar histórico — com **avaliação da comunidade** e **elenco** na página da obra (conforme o provedor ativado).
- Escolher a interface (Minimalista/Beta — mesmo desenho hoje) e a cor de destaque; padrão global em Administração → Aparência; metadados em **Administração → Metadados**.
- Acompanhar armazenamento, sessões e processamento no painel administrativo, com os jobs `METADATA` por provedor (`provider: tmdb|tvmaze`).

## Requisitos

- **Instalação com Docker:** Docker + Compose v2 (ou Dockge) em Linux (ou Docker Desktop), porta 8585 livre (publicada **só no próprio servidor** por padrão) e disco para `NEXORA_DATA_PATH`. FFmpeg/FFprobe já vão na imagem. Vias: **build local** com o `compose.yaml` desta árvore ou **imagem pública** `ghcr.io/abacaximoon/nexora:v0.2.7`/`:latest` (linux/amd64; sem login). Para metadados: acesso de saída para `api.tvmaze.com`/`static.tvmaze.com` (TVmaze, só com consentimento) e `api.themoviedb.org`/`image.tmdb.org` (TMDB, com credencial + consentimento). Sem consentimento/credencial, o app segue 100% local.
- **Desenvolvimento local:** Node.js ≥ 24, PostgreSQL ≥ 12 (17 é o usado no Compose), Redis ≥ 7 e FFmpeg/FFprobe no PATH. Detalhes em [DEVELOPMENT.md](DEVELOPMENT.md).

## Instalar (Docker / Dockge) — exemplo

1. Obtenha o código: baixe a [release v0.2.7](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.7) (ou clone a `main`). A imagem é compilada localmente a partir dele.
2. Crie o `.env` ao lado do `compose.yaml` com `POSTGRES_PASSWORD` e `REDIS_PASSWORD` (ou `node scripts/generate-env.mjs`). Opcional: `NEXORA_TMDB_CREDENTIAL` (senão, informe pelo painel). O **TVmaze não precisa de nada** — só de consentimento.
3. `docker compose up -d --build`. Acesse `http://127.0.0.1:8585` no próprio servidor. Mantenha o endereço local padrão durante a configuração inicial.
4. Conclua o **assistente de instalação** (rápido com 4 etapas ou avançado com 11). A primeira pessoa a terminar vira administradora. O botão **"Pular configuração (modo de teste)"** vem **desligado** no Compose (`NEXORA_SETUP_SKIP:-false`).
5. Para metadados: **Administração → Metadados** → autorize o TVmaze (séries) e/ou configure o TMDB (opcional) → testar → reprocessar (guia acima).

## Rodar sem Docker (desenvolvimento) — exemplo

```sh
npm install && node scripts/generate-env.mjs
npm run prisma:migrate && npm run dev:api &   # API em http://localhost:8585
npm run dev:worker                            # em outro terminal
npm run dev -w @nexora/web                    # Vite em http://localhost:5173 (proxy /api)
```

Fora de produção, o assistente pode exibir o **"Pular configuração (modo de teste)"** — veja os avisos abaixo. Os perfis do `scripts/local-beta.mjs` já sobem nesse modo.

## Como testar

1. Confirme `GET /api/health` (`status: ok`, `version: 0.2.7`) e rode o assistente (ou pule em teste local isolado).
2. **Sem consentimento**: TVmaze e TMDB desligados — reprocessar bloqueado (409) e nada sai da máquina.
3. **TVmaze (séries)**: autorize, teste com uma biblioteca pequena e confira vínculo, ambíguo/remakes (escolha manual), preenchimento só de campos vazios, avaliação sem contagem, atribuição CC BY-SA e a junção de **episódios soltos**. Desautorize e confirme que as chamadas param.
4. **TMDB (opcional)**: credencial pelo painel em HTTPS/VPN; mesma checagem da 0.2.6. Um provedor por obra (409 até desvincular).
5. Suítes: `npm run lint`, `npm run typecheck`, `npm test` e `npm run test:e2e` (Chromium; app em execução e estado limpo) — a suíte cobre os fluxos TVmaze/TMDB com **provedores simulados**. Resultados e coberturas registradas: [TASKS.md](TASKS.md).
6. O que **não** está validado (teste no seu ambiente): subida real da stack com os seus dados, provedores contra os serviços reais (fora os pontos registrados em `TASKS.md`), Firefox/Safari, aparelho físico, HDR, leitor de tela, zoom 200% e acervos grandes.

## Avisos sobre o "Pular configuração (modo de teste)"

- **Exclusivo para desenvolvimento/testes.** Um clique cria um administrador de testes (`admin@nexora.local`, com senha forte exibida **uma única vez**) e a biblioteca **Não classificados**.
- Fora de produção o botão aparece por padrão; em **produção/Docker vem desligado** (`NEXORA_SETUP_SKIP:-false`) e só aparece com `NEXORA_SETUP_SKIP=true` no `.env`.
- **Nunca habilite em servidor exposto:** com o modo ativo antes do setup concluído, **qualquer visitante pode criar um administrador**.

## Limitações conhecidas

- **Use apenas em rede de confiança** (bind padrão só no próprio servidor). `npm audit`: a produção não tem críticas; a cadeia de ferramentas de desenvolvimento tem alertas conhecidos (a CI bloqueia apenas críticas de produção; a etapa completa não bloqueia).
- **Metadados externos**: TVmaze exige **consentimento próprio** (não herda o do TMDB); TMDB exige **credencial + consentimento**. Exercitados em ambiente controlado com **servidores simulados**; comportamento contra os serviços reais (limites, indisponibilidade) não foi validado. Busca sem correspondência vira `AMBIGUOUS`/`NOT_FOUND` e exige correção manual. Não há AniList, coleções nem sincronização periódica (o `refresh` é manual, por obra ou lote).
- **Dados do TVmaze podem vir em inglês**; a avaliação não tem contagem de votos; obras com dados TVmaze exibem sempre a atribuição **"Dados e imagens: TVmaze" + CC BY-SA 4.0** (links). As imagens dos provedores ficam **no seu cache** (rotas autenticadas; esvaziar não perde o catálogo — re-baixa quando necessário). Artes locais (FFmpeg) seguem a fonte padrão.
- **Sem transcodificação/remux/HLS**: só Direct Play; MKV/HEVC podem não tocar. Sem troca de faixa de áudio incorporada e sem capítulos na UI; pôster é recorte central; HDR não testado.
- **Beta e Minimalista são hoje a mesma interface** (`uiVariant` persistido; pode mudar — pré-1.0).
- Sem backup/restauração automatizado (rotina manual em [docs/DOCKER.md](docs/DOCKER.md)), sem salas sincronizadas/WebSocket (polling), sem controle parental, 2FA, notificações e apps de TV.
- **Execute uma única instância da API** (travas em memória). Retomar upload após recarregar a página exige reselecionar o arquivo.
- A atualização da stack em Docker/Dockge com dados de uma instalação anterior **não foi validada em servidor real**; a verificação das imagens publicadas rodou em ambiente isolado de CI. Registros por versão: [TASKS.md](TASKS.md).
- Testes E2E cobrem Chromium; Safari/Firefox, aparelho real, leitor de tela e zoom 200% não foram validados.
- O repositório é público, mas **não tem licença de distribuição definida** — a publicação não concede direitos de redistribuição; a escolha cabe ao mantenedor. Os termos do TMDB correm por quem configura a credencial; dados/imagens do **TVmaze** vêm sob **CC BY-SA 4.0** com atribuição exibida na UI.

## Documentação

- [docs/DOCKER.md](docs/DOCKER.md) — instalação, upgrades, backup | [docs/API.md](docs/API.md) — endpoints (TMDB, TVmaze, episódios soltos)
- [ARCHITECTURE.md](ARCHITECTURE.md) — arquitetura e fluxos reais | [DEVELOPMENT.md](DEVELOPMENT.md) — ambiente e comandos
- [TASKS.md](TASKS.md) — status detalhado | [ROADMAP.md](ROADMAP.md) — fases | [CHANGELOG.md](CHANGELOG.md) — histórico
- [SECURITY.md](SECURITY.md) — modelo de segurança | [docs/LICENSES.md](docs/LICENSES.md) — licenças de dependências
- [AGENTS.md](AGENTS.md) — convenções para agentes | [CONTRIBUTING.md](CONTRIBUTING.md) — contribuição
