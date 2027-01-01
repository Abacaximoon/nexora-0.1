#!/bin/sh
# Inicia como root só para ajustar UID/GID; o processo final roda como usuário comum.
set -eu

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "${1:-tudo}" = tudo ]; then
  if [ "$PUID" = 999 ]; then
    echo "PUID 999 é o do banco de dados dentro do contêiner. Use outro." >&2
    exit 1
  fi
  # Trava no próprio volume do banco, mantida enquanto o contêiner viver: dois contêineres no mesmo
  # volume corromperiam o banco.
  exec 9< /var/lib/postgresql/data
  if ! flock -n 9; then
    echo "Outro contêiner do Nexora já usa este banco de dados. Pare-o antes de subir este." >&2
    exit 1
  fi
fi

if [ "$(id -u)" = "0" ]; then
  if [ "$PUID" = "0" ] || [ "$PGID" = "0" ]; then
    echo "PUID/PGID 0 (root) não é permitido." >&2
    exit 1
  fi
  groupmod -o -g "$PGID" nexora
  usermod -o -u "$PUID" -g "$PGID" nexora
  # /media: as permissões da biblioteca pertencem ao usuário do host. A única exceção é a pasta
  # que o Docker acabou de criar (vazia e de root), para que os envios possam ser importados.
  if [ -d /media ] && [ "$(stat -c %u /media)" = "0" ] && [ -z "$(ls -A /media)" ]; then
    chown "$PUID:$PGID" /media || echo "Não foi possível ajustar o dono de /media." >&2
  fi
  for dir in /transcode /uploads /backups; do
    chown "$PUID:$PGID" "$dir"
  done
  # /config: só a pasta e a chave da credencial do TMDB, que precisam acompanhar uma troca de
  # PUID/PGID. Sem -R: outros arquivos, links e montagens ali não são do Nexora. -h e o teste de -L:
  # nunca o alvo de um symlink. Falha não impede o início (ex.: montagem que não aceita chown); se a
  # chave ficar ilegível, o painel informa e o resto do servidor funciona.
  chown -h "$PUID:$PGID" /config || echo "Não foi possível ajustar o dono de /config." >&2
  if [ -f /config/tmdb.key ] && [ ! -L /config/tmdb.key ]; then
    chown -h "$PUID:$PGID" /config/tmdb.key || echo "Não foi possível ajustar o dono de /config/tmdb.key." >&2
  fi
  # /cache só tem dados derivados e regeneráveis (miniaturas): o -R (que não segue symlinks) faz o
  # que já existe acompanhar uma troca de PUID/PGID. Falha aqui não impede o início: o worker pode
  # estar trocando um temporário neste instante.
  chown -R "$PUID:$PGID" /cache || echo "Não foi possível ajustar o dono de /cache." >&2
  # Parciais são reabertos para escrita: os arquivos que já existem também precisam do novo dono.
  # -R não segue symlinks e fica restrito a /uploads.
  mkdir -p /uploads/.partial /uploads/.incoming /uploads/.trash
  chown -R "$PUID:$PGID" /uploads/.partial /uploads/.incoming /uploads/.trash
  run_as="gosu nexora"
else
  run_as=""
fi

case "${1:-tudo}" in
  tudo)
    # Contêiner único: o supervisor fica como root para dar a cada processo o seu usuário.
    exec node /usr/local/lib/nexora/unico.mjs
    ;;
  api)
    $run_as node /app/node_modules/prisma/build/index.js migrate deploy \
      --schema /app/packages/database/prisma/schema.prisma
    exec $run_as node /app/apps/api/dist/main.js
    ;;
  worker)
    exec $run_as node /app/apps/worker/dist/main.js
    ;;
  *)
    exec $run_as "$@"
    ;;
esac
