<p align="center">
  <img src="docs/assets/banner.svg" alt="Nexora: os filmes e as séries da sua casa, no navegador do computador, do celular ou da TV." width="100%">
</p>

<p align="center">
  <a href="https://github.com/Abacaximoon/nexora-0.1/releases/latest"><img src="https://img.shields.io/github/v/release/Abacaximoon/nexora-0.1?label=vers%C3%A3o&color=2b2d31" alt="Versão mais recente"></a>
  <a href="https://github.com/Abacaximoon/nexora-0.1/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Abacaximoon/nexora-0.1/ci.yml?branch=main&label=testes" alt="Situação dos testes"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-AGPL--3.0-2b2d31" alt="Licença AGPL 3.0"></a>
</p>

<p align="center">
  <a href="#instalar">Instalar</a> ·
  <a href="#o-que-ele-faz">Recursos</a> ·
  <a href="#o-que-ele-ainda-não-faz">Limites</a> ·
  <a href="docs/DOCKER.md">Guia de Docker</a> ·
  <a href="docs/CHANGELOG.md">Novidades</a>
</p>

Nexora é um servidor de filmes, séries e vídeos que roda no seu próprio equipamento. Os arquivos ficam com você, cada pessoa da casa tem a própria conta e continua de onde parou. Tudo vem em **um contêiner só**, sem senhas de banco para criar.

> [!IMPORTANT]
> O projeto ainda não chegou à 1.0. Faça uma [cópia dos dados](docs/DOCKER.md#backup-e-restauração) antes de atualizar.

## O que ele faz

**Assistir**
- Reproduz os arquivos originais, com legendas SRT e VTT.
- Guarda progresso e histórico de cada pessoa.

**Montar o acervo**
- Recebe vídeos pelo navegador, com pausa e retomada, ou lê pastas que já existem no servidor.
- Organiza tudo em bibliotecas.
- Gera capas a partir dos próprios vídeos.
- Com a sua autorização, busca capas, sinopses e episódios em AniList, Jikan, Kitsu, Wikidata e Wikipédia, sem cadastro. TVmaze e TMDB são opcionais.

**Cuidar do servidor**
- Define por papel quem acessa cada biblioteca.
- Mostra em um painel o que precisa de atenção: serviços, discos e tarefas.

## Instalar

Você precisa do Docker com Compose v2 (ou Docker Desktop, ou Dockge).

### 1. Suba o Nexora

Com a imagem pronta (Linux amd64), em uma pasta nova:

```sh
mkdir nexora && cd nexora
curl -fsSL -o compose.yaml https://raw.githubusercontent.com/Abacaximoon/nexora-0.1/main/compose.dockge.yaml
docker compose up -d
```

No Dockge, crie uma stack chamada `nexora`, cole o conteúdo de [`compose.dockge.yaml`](compose.dockge.yaml) e clique em **Deploy**.

<details>
<summary>Prefere compilar a partir do código?</summary>

```sh
git clone https://github.com/Abacaximoon/nexora-0.1.git nexora
cd nexora
docker compose up -d --build
```

A primeira compilação demora alguns minutos e precisa de internet.

</details>

> [!WARNING]
> Os dois caminhos guardam os vídeos em pastas diferentes. Se você já tem uma instalação, não troque um arquivo pelo outro sem [ajustar os `volumes`](docs/DOCKER.md#dockge-com-a-imagem-pronta).

### 2. Pegue o código de configuração

```sh
docker compose logs nexora
```

Procure a linha `Código para configurar este servidor`. Ele impede que outra pessoa da rede crie a conta de administrador antes de você.

### 3. Abra no navegador

Acesse `http://IP-DO-SERVIDOR:8585` (na própria máquina, `http://localhost:8585`), digite o código e siga o assistente. Se outros aparelhos não conseguirem abrir, libere a porta 8585 no firewall do servidor.

### 4. Convide as pessoas da casa

Em **Administração > Usuários e papéis**, crie uma conta para cada uma e escolha o papel. Depois, cada pessoa troca a própria senha em **Configurações**. Não há cadastro aberto.

## Ajustes

São opcionais e ficam num arquivo `.env` ao lado do `compose.yaml`. Depois de mudar, rode `docker compose up -d`.

| Variável | Para quê | Padrão |
|---|---|---|
| `NEXORA_PORT` | Porta do Nexora | `8585` |
| `NEXORA_USER_DAILY_UPLOAD_BYTES` | Quanto cada pessoa pode enviar por dia (0 = sem limite) | 500 GiB |
| `NEXORA_MEMORY_LIMIT` | Memória máxima do contêiner inteiro, com o banco | `4g` |
| `PUID` e `PGID` | Dono dos arquivos no servidor | `1000` |
| `NEXORA_MEDIA_PATH` | Pasta dos vídeos, **só com a imagem pronta** | `./media` |
| `NEXORA_DATA_PATH` | Pasta dos vídeos e arquivos gerados, **só compilando** | `./data` |
| `NEXORA_BIND_ADDRESS` | `127.0.0.1` atende só a própria máquina, **só compilando** | `0.0.0.0` |

O [guia de Docker](docs/DOCKER.md) cobre HTTPS, atualização, cópia de segurança e discos de rede.

## Segurança e privacidade

- **Rede:** o acesso padrão é por HTTP, e quem estiver na mesma rede consegue capturar senhas. Em casa, com rede confiável, costuma bastar. Em rede compartilhada, ative o [HTTPS](docs/DOCKER.md#https-na-rede-local).
- **Fora de casa:** não abra a porta 8585 para a internet. Use uma VPN.
- **Metadados:** nada é consultado sem a sua autorização, e os vídeos nunca são enviados. A busca manda dados da obra, como título, ano, temporada e episódio.

Para relatar uma falha de segurança, veja [SECURITY.md](.github/SECURITY.md).

## O que ele ainda não faz

- **Converter vídeos.** Formatos que o navegador não toca, como parte dos MKV e HEVC, não abrem.
- **Filtrar por classificação indicativa.** Para crianças, libere só as bibliotecas adequadas.
- **Agendar cópias de segurança.** Há [scripts manuais](docs/DOCKER.md#backup-e-restauração).
- **Autenticação em dois fatores e aplicativos de TV.**
- **Impedir cópia por quem pode assistir.** A permissão "Baixar mídia" controla o botão de download, mas o navegador precisa receber o vídeo para tocá-lo.

## Para onde vai

A ordem planejada até a 1.0, sem datas:

| Versão | Foco |
|---|---|
| 0.5 | Conversão de MKV e HEVC, troca de áudio e legendas embutidas |
| 0.6 | Correções do que os primeiros usuários encontrarem |
| 1.0-rc | Só correções, por cerca de quatro semanas |
| 1.0 | Quando a versão de teste passar sem perda de dados nem erro grave |

## Desenvolver

Node.js 24, PostgreSQL 12 ou mais novo, Redis 7 e FFmpeg.

```sh
npm install && node scripts/generate-env.mjs
npm run prisma:migrate
npm run dev:api                 # http://localhost:8585
npm run dev:worker              # em outro terminal
npm run dev -w @nexora/web      # http://localhost:5173
```

Leia também: [Desenvolvimento](docs/DEVELOPMENT.md), [Arquitetura](docs/ARCHITECTURE.md), [API](docs/API.md), [Como contribuir](.github/CONTRIBUTING.md) e [Licenças de terceiros](docs/LICENSES.md).

## Licença

[GNU AGPL 3.0](LICENSE). Você pode usar, modificar e redistribuir o Nexora. Se distribuir uma versão modificada ou oferecê-la a outras pessoas pela rede, publique o código com as mesmas liberdades. As dependências mantêm as [próprias licenças](docs/LICENSES.md).
