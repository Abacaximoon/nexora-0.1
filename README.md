# Nexora

> ## Nexora **v0.2.5** — release pública de 29/12/2026
> Publicada com autorização explícita do dono: **[Release v0.2.5 no GitHub](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5)** · [Novidades da v0.2.5](#novidades-da-v025) · [CHANGELOG](CHANGELOG.md)
> **Projeto pré-1.0 em desenvolvimento** — funcionalidades podem apresentar instabilidades ou sofrer alterações. Além do **código-fonte** (tag `v0.2.5` = `ba0e9ac`), há **imagem Docker pública**: `ghcr.io/abacaximoon/nexora:v0.2.5` e `:latest` (mesmo digest `sha256:5a4334…b34df`, linux/amd64, versão 0.2.5 na imagem), publicada em 29/12/2026 com autorização do dono ([run 52443560893](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52443560893), `main` em `6518528`; build, inspeção de camadas, smoke e stack isolada API/worker/SPA no runner; leitura anônima confirmada). A CI da árvore enviada passou ([run 52439880882](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52439880882), commit `536486f`). A instalação pelo `compose.yaml` desta árvore (build local **no seu host**) segue sendo a via oficial da tag; **a subida no seu servidor e o upgrade com dados reais continuam sendo validação sua**.
> Histórico datado (28/12/2026): a `0.2.0-beta.3` foi distribuída como pré-release de código com imagem no GHCR do projeto (pacote privado e, em run posterior, cópia em pacote público); essas imagens históricas **não** instalam a 0.2.5. Se você já usa o Nexora a partir da 0.1 ou da Beta 3, leia o [guia de atualização](docs/DOCKER.md) antes de trocar o Compose.

O Nexora é um servidor pessoal de filmes, séries e vídeos. Você guarda os arquivos no seu próprio servidor e usa o navegador para organizar a biblioteca, assistir e continuar de onde parou. Há **duas opções de interface** (**Minimalista** e **Beta**) compartilhando a mesma API, escolhidas por usuário ou pelo padrão do servidor; **desde a rodada final da 0.2.5 as duas são idênticas**: ambas renderizam o **desenho da Beta 3** (menu lateral fixável, busca, "Olá", destaques rotativos e primeiro acesso), com mesma descrição/prévia no seletor — muda só o nome/marcação; a preferência `uiVariant` continua persistida normalmente.

**compose.yaml** (instalação única) · [Guia de instalação](docs/DOCKER.md) · [CHANGELOG](CHANGELOG.md) · [Release v0.2.5](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5)

## Novidades da v0.2.5

- **Miniaturas, capas e fundos gerados a partir dos seus próprios vídeos** (FFmpeg): a lista de episódios mostra os quadros reais (`stillUrl`), e obras ganham pôster (480×720) e fundo (1280×720) no destaque do início. Acervo já indexado ganha imagens ao **Escanear**; a rota autenticada `/api/artwork/:id` serve os JPEGs do cache.
- **Interface unificada:** **Minimalista** e **Beta** agora são **idênticas** — ambas renderizam o desenho da Beta 3 (menu lateral fixável, "Buscar no acervo", "Olá, {nome}", destaques rotativos e primeiro acesso), com a mesma descrição/prévia no seletor. As preferências `uiVariant` (por conta) e o padrão do servidor continuam persistidos; o catálogo editorial da Beta e a fonte Bricolage Grotesque foram removidos.
- **"Pular configuração (modo de teste)"** no assistente — função **exclusiva para desenvolvimento/testes**; leia os [avisos abaixo](#avisos-sobre-o-pular-configuração-modo-de-teste).
- **Sem migração de banco nova** em relação à Beta 3 (reusa a tabela `Artwork` e o job `THUMBNAIL`). Lista completa no [CHANGELOG](CHANGELOG.md).

## O que já dá para fazer

- Criar contas e escolher quem pode acessar cada biblioteca (papéis + permissões).
- Assistir com **Direct Play** (HTTP Range), legendas externas SRT/VTT, progresso e histórico por usuário; episódio seguinte sugerido automaticamente.
- **Miniaturas, capas e fundos gerados a partir dos seus próprios vídeos** (FFmpeg, 0.2.5): a lista de episódios mostra os quadros reais (`stillUrl`), e obras ganham pôster (480×720) e fundo (1280×720) no destaque do início. Acervo já indexado ganha imagens ao **Escanear**; a rota autenticada `/api/artwork/:id` serve os JPEGs do cache.
- Importar pastas existentes ou enviar vídeos pelo navegador (tus, com pausa e retomada; o painel de transferências acompanha até 500 envios, 200 guardados no navegador).
- Enviar arrastando para o **cartão** de uma biblioteca, pela biblioteca aberta, pela sua **biblioteca padrão** ou por **Não classificados** (nessa ordem); o destino escolhido nunca é trocado em silêncio. O **Envio manual** à Caixa de Entrada continua para quem quer revisar antes.
- Controlar duplicados: mesmo conteúdo na biblioteca pode virar conflito **"Possível duplicata"** na Caixa de Entrada ou ser **descartado** automaticamente, conforme a preferência da conta.
- Revisar títulos e episódios na **Caixa de Entrada** antes de adicioná-los ao catálogo.
- **Mover obras entre bibliotecas** (só a vinculação muda; nenhum arquivo é copiado ou removido) e editar ano, classificação e sinopse **em lote** — até 500 obras por operação.
- Buscar, favoritar, manter uma lista pessoal e acompanhar o histórico.
- Escolher a interface (**Minimalista** ou **Beta** — hoje com o **mesmo desenho**: menu lateral fixável, busca, "Olá" e destaques rotativos) e a cor de destaque em Configurações; padrão global em Administração → Aparência.
- Acompanhar armazenamento, sessões e processamento no painel administrativo, agora com resumo dos jobs de miniaturas ("N imagens geradas").

## Requisitos

- **Instalação com Docker:** Docker + Compose v2 (ou Dockge) em Linux (ou Docker Desktop), porta 8585 livre (publicada **só no próprio servidor** por padrão) e disco para `NEXORA_DATA_PATH`. FFmpeg/FFprobe já vão na imagem. Duas vias: **(a) build local** com o `compose.yaml` desta árvore (`nexora:0.2.5`, a via oficial da tag, sem download de registro) ou **(b) imagem pública pronta** `ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest` (linux/amd64, publicada em 29/12/2026 com autorização; sem login — ver [docs/DOCKER.md](docs/DOCKER.md)). Em ambos os casos a stack **nunca foi subida neste host de desenvolvimento**; valide no seu ambiente.
- **Desenvolvimento local:** Node.js ≥ 24, PostgreSQL ≥ 12 (17 é o usado no Compose), Redis ≥ 7 e FFmpeg/FFprobe no PATH. Detalhes em [DEVELOPMENT.md](DEVELOPMENT.md).

## Instalar (Docker / Dockge) — exemplo

1. Obtenha o código no servidor: baixe a release [v0.2.5](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5) ou clone o repositório (a imagem é compilada localmente a partir dele).
2. Crie o `.env` ao lado do `compose.yaml` com `POSTGRES_PASSWORD` e `REDIS_PASSWORD` (ou `node scripts/generate-env.mjs`).
3. `docker compose up -d --build`. Acesse `http://127.0.0.1:8585` no próprio servidor. Mantenha o endereço local padrão durante a configuração inicial e a avaliação.
4. Conclua o **assistente de instalação** (boas-vindas; modo rápido com 4 etapas ou avançado com 11). A primeira pessoa a terminar vira administradora. No Compose o botão **"Pular configuração (modo de teste)"** vem **desligado** (`NEXORA_SETUP_SKIP:-false`); ligá-lo é escolha explícita e só faz sentido em teste isolado.

Os arquivos ficam sob `NEXORA_DATA_PATH` (padrão `./data`: `media`, `uploads`, `cache`, `transcode`, `backups`; em `cache/thumbnails` vivem as **artes geradas**, regeneráveis pelo **Escanear**). Atualizando de uma instalação 0.1.0, leia o passo a passo em [docs/DOCKER.md](docs/DOCKER.md) (volumes antigos precisam ser copiados antes). **Alternativa sem build:** usar a imagem pública `ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest` no Compose (API e worker na mesma imagem, `/cache` compartilhado, sem bloco `build:`) — passo a passo e verificação em [docs/DOCKER.md](docs/DOCKER.md). **A stack em Docker nunca foi subida neste host**: a publicação da imagem 0.2.5 passou por build, inspeção de camadas, smoke e stack isolada **no runner** (run [52443560893](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52443560893)) — a subida no seu servidor é validação sua.

## Rodar sem Docker (desenvolvimento) — exemplo

```sh
npm install && node scripts/generate-env.mjs
npm run prisma:migrate && npm run dev:api &   # API em http://localhost:8585
npm run dev:worker                            # em outro terminal
npm run dev -w @nexora/web                    # Vite em http://localhost:5173 (proxy /api)
```

Fora de produção, o assistente pode exibir o **"Pular configuração (modo de teste)"** (0.2.5) — veja os avisos abaixo. Os perfis do `scripts/local-beta.mjs` já sobem nesse modo.

## Como testar

1. Confirme `GET /api/health` com `status: ok` e `version: 0.2.5`; abra `http://127.0.0.1:8585` e percorra o assistente (ou pule em teste local isolado).
2. Envie vídeos por arrastar (cartão da biblioteca → biblioteca aberta → padrão → Não classificados), revise a **Caixa de Entrada** (inclusive "Possível duplicata") e clique **Escanear** para gerar as artes do acervo já indexado; abra uma obra e confira pôster/fundo e os quadros dos episódios (`/api/artwork/:id`).
3. Reproduza com **Direct Play** (MKV/HEVC podem não tocar no navegador — não há transcodificação), teste legendas SRT/VTT, progresso, "próximo episódio" e a troca de interface/cor em Configurações (Beta e Minimalista hoje idênticas).
4. Suítes locais registradas nesta árvore (28/12/2026): `npm run lint` (0 erros/0 avisos), `npm run typecheck`, `npm test` (**473 unitários**) e `npm run test:e2e` (Chromium, **19+2** cenários; exige app em execução e estado limpo). A integração (`npm run test:integration`) tem registro local anterior (**221/0**, não reexecutado na rodada local; os **221** foram reproduzidos na **CI do envio** — run 52439880882, com E2E 19; os 2 opt-in seguem só locais).
5. O que **não** está validado (teste no seu ambiente antes de confiar): subida real da stack em Docker/Dockge, upgrade com dados da 0.1, Firefox/Safari, aparelho físico, HDR, leitor de tela, zoom 200% e acervos grandes. A imagem pública existe (`ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest`; a verificação da publicação — camadas, smoke e stack isolada — rodou **no runner**, não no seu servidor) e a CI da árvore enviada passou (run [52439880882](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52439880882), commit `536486f`), mas isso **não cobre a subida real com os seus dados**.

## Avisos sobre o "Pular configuração (modo de teste)"

- **Exclusivo para desenvolvimento/testes.** Um clique cria um administrador de testes (`admin@nexora.local`, com senha forte exibida **uma única vez**) e a biblioteca **Não classificados** — útil para avaliar sem percorrer as 11 etapas.
- Fora de produção o botão aparece por padrão; em **produção/Docker vem desligado** (`NEXORA_SETUP_SKIP:-false`) e só aparece com `NEXORA_SETUP_SKIP=true` no `.env` — escolha explícita, que **só faz sentido em teste isolado**.
- **Nunca habilite em servidor exposto:** com o modo ativo antes do setup concluído, **qualquer visitante pode criar um administrador**. Em uso real, conclua o assistente e deixe o gate desligado.

## Limitações conhecidas

- **Use apenas em rede de confiança** (o bind padrão já restringe a escuta ao próprio servidor; liberar a rede é escolha explícita). Auditoria em 29/12/2026 (árvore publicada): produção com **7 alertas — 4 altos, 3 moderados, sem críticas** (`npm audit --omit=dev`); relatório completo com **12 (2 críticas, 6 altas, 4 moderadas)** na cadeia de ferramentas de desenvolvimento (Prisma CLI/BullMQ/Vitest). A CI bloqueia apenas críticas de produção; a etapa completa não bloqueia.
- O **"Pular configuração (modo de teste)"** é apenas para desenvolvimento/testes — ver os avisos acima: habilitá-lo num servidor exposto permite que qualquer visitante crie um administrador.
- **Sem transcodificação/remux/HLS**: só Direct Play. MKV/HEVC e contêineres que o navegador não decodifica podem não tocar. O assistente e a interface informam isso; metadados externos (TMDB/AniList) também **não** estão implementados.
- Sem troca de faixa de áudio incorporada e sem capítulos na UI do player. As **artes geradas existem desde a 0.2.5**, mas com limites reais: acervo já indexado só ganha imagens após **Escanear**; apagar o cache exige **Escanear** (ou mudança de conteúdo) para recriar; o pôster é um **recorte central** do quadro 16:9 (pode cortar laterais); HDR **não foi testado**.
- **Beta e Minimalista são hoje a mesma interface:** as duas opções persistem (`uiVariant` por conta + padrão do servidor), mas compartilham **o mesmo desenho** (Beta 3: menu lateral fixável, busca, "Olá", destaques rotativos, primeiro acesso; mesma descrição/prévia no seletor; `data-ui` sempre `minimal`). O catálogo editorial da Beta e a fonte Bricolage Grotesque foram **removidos na rodada final da 0.2.5**; estágios anteriores ("sala de projeção", unificação clássica, "sala de cinema editorial" com Italiana/Cormorant) também não existem mais. É software pré-1.0 em evolução: a diferenciação visual pode voltar a mudar.
- Sem backup/restauração automatizado (rotina manual em [docs/DOCKER.md](docs/DOCKER.md)), sem salas sincronizadas/WebSocket (o frontend faz polling), sem controle parental, 2FA, notificações e apps de TV.
- **Execute uma única instância da API**: as travas de upload e da Caixa de Entrada são em memória.
- Retomar upload após recarregar a página exige reselecionar o mesmo arquivo (a sessão retomada é a mesma, sem duplicar o envio).
- A atualização da stack em Docker/Dockge com dados de uma instalação anterior **não foi validada** (histórico da Beta 3: build/inspeção da imagem passaram na CI, e a publicação da época subiu uma stack de teste no runner Linux). A subida no host do usuário e o upgrade real com volumes da 0.1 seguem sem teste. A 0.2.5 foi publicada em 29/12/2026 como **release de código + imagem no GHCR público** (run [52443560893](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52443560893): build, inspeção de camadas, smoke e stack isolada API/worker/SPA no runner; CI verde no envio — run 52439880882). Consulte os [testes locais](TASKS.md).
- Testes E2E cobrem Chromium (desktop e celular emulado); Safari/Firefox, aparelho real, leitor de tela e zoom 200% não foram validados.
- O repositório tornou-se **público** em 29/12/2026, mas **ainda não tem licença de distribuição definida** — a publicação não concede direitos de redistribuição; a escolha da licença cabe ao mantenedor.

## Documentação

- [docs/DOCKER.md](docs/DOCKER.md) — operação com Docker/Dockge e upgrade 0.1→0.2 | [docs/API.md](docs/API.md) — endpoints
- [ARCHITECTURE.md](ARCHITECTURE.md) — arquitetura e fluxos reais | [DEVELOPMENT.md](DEVELOPMENT.md) — ambiente e comandos
- [TASKS.md](TASKS.md) — status detalhado | [ROADMAP.md](ROADMAP.md) — fases | [CHANGELOG.md](CHANGELOG.md) — histórico
- [SECURITY.md](SECURITY.md) — modelo de segurança | [docs/LICENSES.md](docs/LICENSES.md) — licenças de dependências
- [AGENTS.md](AGENTS.md) — convenções para agentes | [CONTRIBUTING.md](CONTRIBUTING.md) — contribuição
