# Nexora

> **Projeto em desenvolvimento — Nexora 0.2.0 Beta** (versão técnica `0.2.0-beta.3`).
> Esta é uma versão de desenvolvimento do Nexora. Algumas funcionalidades podem apresentar instabilidades ou sofrer alterações.
> **A Beta 3 é uma pré-release privada com código-fonte e imagem Docker privada** ([v0.2.0-beta.3](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets binários; editada para referir a imagem e o run da CI); commit na `main` do repositório privado, e a CI passou em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)). Com autorização explícita do dono, a **imagem** foi publicada apenas como **pacote privado** `ghcr.io/abacaximoon/nexora-private` (tags `v0.2.0-beta.3` e `latest`) pelo novo workflow manual `publish-ghcr-current.yml` (build, inspeção, subida de stack de teste, publicação; [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)); o pacote público `ghcr.io/abacaximoon/nexora` e o histórico privado `ghcr.io/abacaximoon/nexora-0.1` **não foram alterados**. Não há deploy automático nem release pública. O botão **Update** do Dockge não baixa código do Git — para usar a imagem pronta (Update puxa `latest`), veja [Atualização pelo GHCR privado](docs/DOCKER.md#atualização-pelo-ghcr-privado-imagem-pronta). Se você já usa o Nexora, leia o [guia de atualização](docs/DOCKER.md#o-botão-update-do-dockge-instala-a-beta-3) antes de trocar o Compose.

O Nexora é um servidor pessoal de filmes, séries e vídeos. Você guarda os arquivos no seu próprio servidor e usa o navegador para organizar a biblioteca, assistir e continuar de onde parou. A partir da 0.2 há **duas interfaces completas** compartilhando a mesma API: **Beta** (nova, cinematográfica, animada) e **Minimalista** (visual original), escolhidas por usuário ou pelo padrão do servidor.

**compose.yaml** (instalação única) · [Guia de instalação](docs/DOCKER.md) · [CHANGELOG](CHANGELOG.md)

## O que já dá para fazer

- Criar contas e escolher quem pode acessar cada biblioteca (papéis + permissões).
- Assistir com **Direct Play** (HTTP Range), legendas externas SRT/VTT, progresso e histórico por usuário; episódio seguinte sugerido automaticamente.
- Importar pastas existentes ou enviar vídeos pelo navegador (tus, com pausa e retomada; o painel de transferências acompanha até 500 envios, 200 guardados no navegador).
- Enviar arrastando para o **cartão** de uma biblioteca, pela biblioteca aberta, pela sua **biblioteca padrão** ou por **Não classificados** (nessa ordem); o destino escolhido nunca é trocado em silêncio. O **Envio manual** à Caixa de Entrada continua para quem quer revisar antes.
- Controlar duplicados: mesmo conteúdo na biblioteca pode virar conflito **"Possível duplicata"** na Caixa de Entrada ou ser **descartado** automaticamente, conforme a preferência da conta.
- Revisar títulos e episódios na **Caixa de Entrada** antes de adicioná-los ao catálogo.
- **Mover obras entre bibliotecas** (só a vinculação muda; nenhum arquivo é copiado ou removido) e editar ano, classificação e sinopse **em lote** — até 500 obras por operação.
- Buscar, favoritar, manter uma lista pessoal e acompanhar o histórico.
- Escolher a interface (Beta ou Minimalista) e a cor de destaque em Configurações; padrão global em Administração → Aparência.
- Acompanhar armazenamento, sessões e processamento no painel administrativo.

## Requisitos

- **Instalação com Docker:** Docker + Compose v2 (ou Dockge) em Linux (ou Docker Desktop), porta 8585 livre (publicada **só no próprio servidor** por padrão) e disco para `NEXORA_DATA_PATH`. FFmpeg/FFprobe já vão na imagem. O `compose.yaml` oficial da tag compila a imagem **no seu host, a partir do código** — sem download de registro; há como alternativa a imagem pronta do **GHCR privado** (leia [docs/DOCKER.md](docs/DOCKER.md#atualização-pelo-ghcr-privado-imagem-pronta)).
- **Desenvolvimento local:** Node.js ≥ 24, PostgreSQL ≥ 12 (17 é o usado no Compose), Redis ≥ 7 e FFmpeg/FFprobe no PATH. Detalhes em [DEVELOPMENT.md](DEVELOPMENT.md).

## Instalar (Docker / Dockge) — exemplo

1. Coloque o código do repositório no servidor (a imagem é compilada localmente a partir dele).
2. Crie o `.env` ao lado do `compose.yaml` com `POSTGRES_PASSWORD` e `REDIS_PASSWORD` (ou `node scripts/generate-env.mjs`).
3. `docker compose up -d --build`. Acesse `http://127.0.0.1:8585` no próprio servidor. Mantenha o endereço local padrão durante a configuração e a avaliação privada.
4. Conclua o **assistente de instalação** (boas-vindas; modo rápido com 4 etapas ou avançado com 11). A primeira pessoa a terminar vira administradora.

Os arquivos ficam sob `NEXORA_DATA_PATH` (padrão `./data`: `media`, `uploads`, `cache`, `transcode`, `backups`). Atualizando de uma instalação 0.1.0, leia o passo a passo em [docs/DOCKER.md](docs/DOCKER.md) (volumes antigos precisam ser copiados antes). **O build da imagem passou na CI da Beta 3, mas a subida real da stack em Docker nunca foi testada** — valide no seu ambiente.

## Rodar sem Docker (desenvolvimento) — exemplo

```sh
npm install && node scripts/generate-env.mjs
npm run prisma:migrate && npm run dev:api &   # API em http://localhost:8585
npm run dev:worker                            # em outro terminal
npm run dev -w @nexora/web                    # Vite em http://localhost:5173 (proxy /api)
```

## Limitações conhecidas

- **Use apenas em rede de confiança** (o bind padrão já restringe a escuta ao próprio servidor; liberar a rede é escolha explícita). Registro de auditoria de 28/12/2026: produção sem críticas (`npm audit --omit=dev`); no relatório completo, alertas conhecidos na cadeia de ferramentas de desenvolvimento (2 críticas, 6 altas, 4 moderadas — Prisma CLI/BullMQ/Vitest). A CI bloqueia apenas críticas de produção.
- **Sem transcodificação/remux/HLS**: só Direct Play. MKV/HEVC e contêineres que o navegador não decodifica podem não tocar. O assistente e a interface informam isso; metadados externos (TMDB/AniList) também **não** estão implementados.
- Sem geração de pôsteres/miniaturas, sem troca de faixa de áudio incorporada e sem capítulos na UI do player.
- Sem backup/restauração automatizado (rotina manual em [docs/DOCKER.md](docs/DOCKER.md)), sem salas sincronizadas/WebSocket (o frontend faz polling), sem controle parental, 2FA, notificações e apps de TV.
- **Execute uma única instância da API**: as travas de upload e da Caixa de Entrada são em memória.
- Retomar upload após recarregar a página exige reselecionar o mesmo arquivo (a sessão retomada é a mesma, sem duplicar o envio).
- A atualização da stack em Docker/Dockge com dados de uma instalação anterior **não foi validada**. O build e a inspeção da imagem passaram na CI da Beta 3 ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)), e a publicação privada subiu uma stack de teste no runner Linux ([run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)); mas a subida no host do usuário e o upgrade real com volumes da 0.1 seguem sem teste. Consulte os [testes locais](TASKS.md).
- Testes E2E cobrem Chromium (desktop e celular emulado); Safari/Firefox, aparelho real, leitor de tela e zoom 200% não foram validados.
- O projeto é privado e ainda não tem licença de distribuição pública.

## Documentação

- [docs/DOCKER.md](docs/DOCKER.md) — operação com Docker/Dockge e upgrade 0.1→0.2 | [docs/API.md](docs/API.md) — endpoints
- [ARCHITECTURE.md](ARCHITECTURE.md) — arquitetura e fluxos reais | [DEVELOPMENT.md](DEVELOPMENT.md) — ambiente e comandos
- [TASKS.md](TASKS.md) — status detalhado | [ROADMAP.md](ROADMAP.md) — fases | [CHANGELOG.md](CHANGELOG.md) — histórico
- [SECURITY.md](SECURITY.md) — modelo de segurança | [docs/LICENSES.md](docs/LICENSES.md) — licenças de dependências
- [AGENTS.md](AGENTS.md) — convenções para agentes | [CONTRIBUTING.md](CONTRIBUTING.md) — contribuição
