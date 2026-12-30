# Nexora

Servidor de filmes, séries e vídeos para a sua casa. Você guarda os arquivos no seu próprio equipamento e assiste pelo navegador, no computador, no celular ou na TV, continuando de onde parou.

Versão atual: **0.3.0**. O projeto ainda não chegou à 1.0: faça uma cópia dos dados antes de atualizar.

## Instalar com Docker

Você precisa do Docker com Compose v2 (ou Docker Desktop, ou Dockge) e de internet na primeira vez.

1. Baixe o código e entre na pasta:

   ```sh
   git clone https://github.com/Abacaximoon/nexora-0.1.git nexora
   cd nexora
   ```

2. Crie o arquivo `.env` com senhas aleatórias. Se você tem Node.js, rode `node scripts/generate-env.mjs`. Sem Node.js, use o Docker:

   ```sh
   # Linux e macOS
   docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-bookworm-slim node scripts/generate-env.mjs

   # Windows (PowerShell)
   docker run --rm -v "${PWD}:/app" -w /app node:24-bookworm-slim node scripts/generate-env.mjs
   ```

3. Suba o Nexora. A primeira vez demora alguns minutos, porque a imagem é compilada na sua máquina:

   ```sh
   docker compose up -d --build
   ```

4. Pegue o código de configuração no log:

   ```sh
   docker compose logs nexora
   ```

   Procure a linha `Código para configurar este servidor`. Ele evita que outra pessoa da rede crie a conta de administrador antes de você.

5. Abra `http://IP-DO-SERVIDOR:8585` em qualquer aparelho da rede (na própria máquina, `http://localhost:8585`), digite o código e siga o assistente.

Se outros aparelhos não conseguirem abrir, libere a porta 8585 no firewall do servidor.

### Convidar outras pessoas

Em **Administração > Usuários e papéis**, crie uma conta para cada pessoa e escolha o papel dela. Depois, cada um troca a própria senha em **Configurações**. Não há cadastro aberto.

### Ajustes comuns

Todos ficam no `.env`; depois de mudar, rode `docker compose up -d`.

| Variável | Para quê | Padrão |
|---|---|---|
| `NEXORA_DATA_PATH` | Pasta dos vídeos e dos arquivos gerados | `./data` |
| `NEXORA_PORT` | Porta do Nexora | `8585` |
| `NEXORA_BIND_ADDRESS` | `0.0.0.0` atende a rede; `127.0.0.1`, só a própria máquina | `0.0.0.0` |
| `NEXORA_USER_DAILY_UPLOAD_BYTES` | Quanto cada pessoa pode enviar por dia (0 = sem limite) | 500 GiB |
| `NEXORA_MEMORY_LIMIT` | Memória máxima da API e do processamento, cada um | `2g` |
| `PUID` e `PGID` | Dono dos arquivos no servidor | `1000` |

O [guia de Docker](docs/DOCKER.md) cobre HTTPS, atualização, cópia de segurança e discos de rede.

### HTTP ou HTTPS

Por padrão o acesso é por HTTP: simples, mas quem estiver na mesma rede consegue capturar senhas. Em casa, com rede confiável, costuma bastar. Em rede compartilhada, ative o [HTTPS](docs/DOCKER.md#https-na-rede-local). Não abra a porta 8585 para a internet; para acessar de fora, use uma VPN.

## O que ele faz

- Reproduz os arquivos originais, com legendas SRT e VTT, progresso e histórico por pessoa.
- Recebe vídeos pelo navegador, com pausa e retomada, ou lê pastas que já existem no servidor.
- Organiza em bibliotecas, com acesso definido por papel.
- Gera capas a partir dos próprios vídeos. Com a sua autorização, busca capas, sinopses e episódios em AniList, Jikan, Kitsu, Wikidata e Wikipédia, sem cadastro. TVmaze e TMDB são opcionais. Só saem título, ano e números de temporada e episódio.
- Mostra em um painel o que precisa de atenção: serviços, discos e tarefas.

## O que ele ainda não faz

- Converter vídeos. Formatos que o navegador não toca, como parte dos MKV e HEVC, não abrem.
- Filtrar por classificação indicativa. Para crianças, libere só as bibliotecas adequadas.
- Fazer cópias de segurança automáticas, autenticação em dois fatores e aplicativos de TV.
- Impedir cópia por quem pode assistir. A permissão "Baixar mídia" controla o botão de download, mas o navegador precisa receber o vídeo para tocá-lo.

## Desenvolver

Node.js 24, PostgreSQL 12 ou mais novo, Redis 7 e FFmpeg.

```sh
npm install && node scripts/generate-env.mjs
npm run prisma:migrate
npm run dev:api                 # http://localhost:8585
npm run dev:worker              # em outro terminal
npm run dev -w @nexora/web      # http://localhost:5173
```

[Desenvolvimento](DEVELOPMENT.md) · [Arquitetura](ARCHITECTURE.md) · [API](docs/API.md) · [Segurança](SECURITY.md) · [Licenças de terceiros](docs/LICENSES.md) · [Contribuir](CONTRIBUTING.md) · [Histórico de versões](CHANGELOG.md)

## Licença

O repositório é público, mas ainda não tem licença definida. Até que tenha, a publicação não concede direito de uso, cópia ou redistribuição.
