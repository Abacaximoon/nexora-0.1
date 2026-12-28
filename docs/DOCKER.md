# Docker

Instalação prevista: imagem pronta `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` (privada), stack com o
`docker-compose.yml` completo no **Dockge** (ou `docker compose` direto). Status em 28/12/2026: o
**build da imagem foi validado no job `docker` da CI** (run 52238077854: compose base+dev, build,
inspeção FFprobe, arquivos e `sh -n`) e a `v0.1.0` foi **publicada como pacote privado** (run
52238662305; digest `sha256:fbce3692dff2b3fa598dc3ba79ec62ebc14b24cad143c4be4efbde56a26644a0`;
repo/pacote PRIVATE e leitura anônima negada na verificação pós-push). **Ainda sem teste —
validação a cargo do usuário**: `pull` autenticado no host Docker, subida da stack e instalação no
Dockge/Proxmox (entrypoint em runtime, PUID/PGID, healthchecks, SIGTERM, `:ro`).

## Requisitos

- Docker + Compose v2 (ou Dockge) em host Linux; FFmpeg/FFprobe já vão na imagem.
- PostgreSQL >= 12 e Redis 7 sobem juntos no Compose (rede interna; não são expostos).
- Para puxar a imagem: um PAT (classic) GitHub com escopo **`read:packages`** somente no ambiente
  de pull (veja abaixo). Fora do Docker (dev), instale FFmpeg/FFprobe ou aponte `FFMPEG_PATH`/`FFPROBE_PATH`.

## Pull da imagem privada (GHCR)

1. Gere o token em GitHub → Settings → Developer settings → Tokens (classic), escopo `read:packages`.
2. Autentique o Docker **no host** (o token não vai para lugar nenhum arquivo do projeto):

   ```sh
   echo "$GHCR_TOKEN" | docker login ghcr.io -u <usuario-github> --password-stdin
   ```

3. No Dockge, o `docker login` precisa ser feito pelo usuário cujo arquivo de autenticação o
   Dockge vê — a doc oficial do Dockge orienta montar `/root/.docker/` no container do Dockge
   quando as stacks usam registros privados. **Nunca** escreva o token no `docker-compose.yml`,
   no `.env` da stack ou em qualquer outro arquivo versionado.

## Passo a passo no Dockge

1. Nova stack → cole **somente** o conteúdo do `docker-compose.yml` do repositório. Não adicione o
   `docker-compose.dev.yml`: ele existe apenas para compilar a imagem localmente fora do Dockge
   (`docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build`).
2. Gere o `.env` da stack (arquivo ao lado do compose, fora do git). `POSTGRES_PASSWORD` e
   `REDIS_PASSWORD` devem ser **valores distintos, aleatórios, em hexadecimal** — use
   `node scripts/generate-env.mjs` no repositório (gera segredos de 64 chars hex) ou outro gerador.
   O Compose exige essas duas variáveis e monta `DATABASE_URL`/`REDIS_URL` internos sozinho.
3. Ajuste no `.env`: `NEXORA_MEDIA_PATH` (pasta da biblioteca no host), `NEXORA_PORT` (padrão 8585),
   `PUID`/`PGID`, `TZ`; `NEXORA_IMAGE` já vem como `ghcr.io/abacaximoon/nexora-0.1:v0.1.0`.
4. Prepare a pasta de mídia no host e suba a stack:

   ```sh
   mkdir -p media && sudo chown -R 1000:1000 media
   ```

5. Acesse `http://SEU_HOST:8585`. A primeira pessoa a concluir o assistente vira administradora:
   faça o setup **antes** de expor o servidor a redes não confiáveis.

Para parar sem perder dados: **Stop** na stack (ou `docker compose down`). `docker compose down -v`
apaga os volumes nomeados, inclusive o banco.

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

| Caminho | Conteúdo |
|---|---|
| `/media` | Biblioteca (`NEXORA_MEDIA_PATH`, padrão `./media`) |
| `/config`, `/cache`, `/transcode`, `/uploads`, `/backups` | Dados da aplicação (volumes nomeados) |
| `postgres-data`, `redis-data` | Banco e filas |

## Permissões

O processo roda como `PUID:PGID` (padrão 1000:1000). O entrypoint ajusta a posse dos volumes da
aplicação, mas nunca faz `chown` em `/media`. Crie a pasta antes e dê permissão no host (comando
acima). Para somente leitura, monte `:ro`; o local aparecerá como `READ_ONLY`.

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
Os volumes `uploads`, `postgres-data` e `redis-data` normalmente ficam no mesmo disco do host:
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

Não existe rota, job nem UI de backup/restauração (o volume `/backups` e a tabela `Backup` são
preparados para o futuro). Para proteger dados manualmente, copie:

- o dump do PostgreSQL (`pg_dump` do banco `nexora`);
- o conteúdo de Redis (AOF em `redis-data`) para o estado das filas;
- os volumes `config` e `uploads`;
- a pasta da mídia em si (a fonte da verdade dos arquivos).

## Limitações atuais

- Uma única instância da API (travas em memória).
- Sem transcodificação, remux ou HLS: só reprodução direta.
- Sem exclusão de obras nem lixeira de mídia; `.trash` de uploads é limpo manualmente.
- Conversão SRT→VTT acontece em memória, com teto de 10 MiB por legenda.
- Em destinos sem hardlink (exFAT, alguns SMB), a publicação usa renomeação com trava.
- A imagem foi **buildada na CI e publicada como pacote privado** (28/12/2026), mas subir a stack,
  autenticar o pull no host e instalar no Dockge/Proxmox **não foi testado** — valide no seu ambiente.
