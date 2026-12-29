#!/bin/sh
# Inicia como root só para ajustar UID/GID; o processo final roda como usuário comum.
set -eu

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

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
  # /config guarda arquivos do próprio Nexora (chave da credencial do TMDB), que precisam continuar
  # legíveis depois de uma troca de PUID/PGID. O -R não segue symlinks.
  chown -R "$PUID:$PGID" /config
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

case "${1:-api}" in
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
