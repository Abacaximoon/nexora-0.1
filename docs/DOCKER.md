# Docker

A instalação compila a imagem **localmente** (`nexora:0.2.0-beta.1`) a partir do código, com o
`compose.yaml` da raiz, via `docker compose` ou Dockge. Não depende de GHCR nem de imagem privada.
São 4 serviços (`nexora`, `nexora-worker`, `postgres`, `redis`); só a porta 8585 é publicada.

**Estado:** o `compose.yaml` e o Dockerfile desta versão **ainda não foram executados em Docker**
(build, subida, healthchecks, PUID/PGID e tamanho da imagem não medidos).

## Requisitos

- Docker + Compose v2 (ou Dockge) em host Linux (ou Docker Desktop); FFmpeg/FFprobe vão na imagem.
- Acesso à internet no primeiro build (imagens base, pacotes apt e npm).

## Passo a passo

1. Obtenha o código do repositório no servidor. No Dockge, coloque-o na pasta da stack: o build
   precisa do código, não apenas do `compose.yaml`.
2. Crie o `.env` ao lado do `compose.yaml` (`node scripts/generate-env.mjs`, ou à mão).
   Obrigatórios: `POSTGRES_PASSWORD` e `REDIS_PASSWORD`, distintos, aleatórios e em hexadecimal.
3. Opcionais: `NEXORA_DATA_PATH` (padrão `./data`), `NEXORA_PORT` (8585), `PUID`/`PGID` (1000), `TZ`.
4. Suba: `docker compose up -d --build`.
5. Acesse `http://SEU_HOST:8585`. A primeira pessoa a concluir o assistente vira administradora:
   faça o setup **antes** de expor o servidor a redes não confiáveis.

Para parar sem perder dados: **Stop** na stack (ou `docker compose down`). `docker compose down -v`
apaga os volumes nomeados, inclusive o banco (não apaga `NEXORA_DATA_PATH`).

## Atualizando de uma instalação 0.1.0

O projeto Compose continua `nexora`: `config`, `postgres-data` e `redis-data` são reaproveitados e
as migrações são aditivas. **Uploads, cache, transcode e backups deixaram de ser volumes nomeados**
e passam a ficar em `NEXORA_DATA_PATH`. Antes de subir a nova versão, com a stack parada, copie o
conteúdo do volume `nexora_uploads` (e de `nexora_backups`, se usado) para
`<NEXORA_DATA_PATH>/uploads`; sem isso, envios pendentes e itens da Caixa de Entrada ficam sem
arquivo. Se a biblioteca usava `NEXORA_MEDIA_PATH`, mova-a para `<NEXORA_DATA_PATH>/media` (dentro
do contêiner continua `/media`). Instalações que usavam `/HD/nexora` só precisam de
`NEXORA_DATA_PATH=/HD/nexora`. Faça backup do banco antes.

## Endereços e primeiros passos

| Endereço | Descrição |
|---|---|
| `/` | Aplicação (SPA servida pela própria API) |
| `/api/docs` | Swagger UI (público por decisão atual: rede local/VPN) |
| `/api/openapi.json` | Documento OpenAPI |
| `/api/health` | Health pública (`ok`/`degraded`/`error`; 503 só sem banco) |

Após o setup: envie vídeos por **Enviar vídeos** (o modo automático organiza e importa quando a
identificação é segura; senão o arquivo espera na **Caixa de Entrada**) ou grave os arquivos na
pasta da biblioteca e clique em **Escanear** em Administração → Gerenciar bibliotecas. Revise os
pendentes em `/inbox` e clique em **Salvar na biblioteca**.

## Volumes

| No contêiner | No host |
|---|---|
| `/media`, `/uploads`, `/cache`, `/transcode`, `/backups` | `<NEXORA_DATA_PATH>/<mesmo nome>`, criadas automaticamente |
| `/config`, `postgres-data`, `redis-data` | Volumes nomeados do Docker |

Garanta que `NEXORA_DATA_PATH` esteja no disco certo: se um HD estiver desmontado, o Docker cria
pastas vazias no caminho.

## Permissões

O processo roda como `PUID:PGID` (padrão 1000:1000). O entrypoint ajusta a posse de `/config`,
`/cache`, `/transcode`, `/uploads` e `/backups`. Em `/media`, só muda o dono quando a pasta está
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
indexa pastas e faz a limpeza (uploads expirados, temporários `.tmp` com mais de 24 h e jobs
encerrados há mais de `NEXORA_JOB_RETENTION_DAYS` dias). Compartilha `/uploads` e `/media` com a API.
Sem o worker, os uploads ficam em "processando" até ele voltar (a fila é persistente).

Execute **uma** instância da API: as travas de upload e da caixa de entrada ficam em memória.

## Uploads

| Pasta em `/uploads` | Conteúdo | Retenção |
|---|---|---|
| `.partial` | Envios em andamento | Apagados ao expirar (`NEXORA_UPLOAD_EXPIRY_DAYS`) ou cancelar |
| `.incoming` | Recebidos aguardando importação ou revisão | Mantidos até importar ou ignorar |
| `.trash` | Itens ignorados na caixa de entrada | **Nunca apagados automaticamente**; limpe manualmente |

`/uploads` e `/media` são montagens diferentes, então importar **copia** o arquivo e depois remove
o original: durante a cópia é preciso espaço para os dois.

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
- O build e a subida desta versão em Docker/Dockge **não foram testados** — valide no seu ambiente.
