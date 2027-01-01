# Diferenças entre o contêiner único e a instalação antiga em quatro serviços, para backup.sh e
# restore.sh. É incluído por eles, com a pasta do projeto como pasta atual.
defined="$(docker compose config --services)"
if printf '%s\n' "$defined" | grep -qx postgres; then
  single=nao
  db_service=postgres
else
  single=sim
  db_service=nexora
fi

in_app() {
  docker compose run --rm --no-deps -T --entrypoint sh nexora -c "$1" < /dev/null
}
in_postgres() {
  docker compose exec -T "$db_service" "$@"
}
# Recebe os serviços de dados da instalação antiga.
# No contêiner único o banco não depende do app: se ele não sobe, fica pausado e o banco no ar.
forced=""
db_up() {
  if [ "$single" = nao ]; then
    docker compose up -d --no-recreate --wait "$@"
  elif ! docker compose up -d --no-recreate --wait nexora; then
    forced=sim
    stop_app
  fi
}
# No contêiner único o banco continua ligado: só o app e o processamento param.
stop_app() {
  if [ "$single" = nao ]; then
    docker compose stop nexora nexora-worker
    return
  fi
  docker compose exec -T nexora nexora-ctl pausar < /dev/null && return 0
  # Contêiner reiniciando sem parar (o app não sobe): marca a pausa por fora e liga de novo.
  in_app 'touch /cache/.nexora-pausado' || return 1
  docker compose restart nexora || return 1
  docker compose up -d --no-recreate --wait nexora
}
wait_app() {
  if [ "$single" = nao ]; then
    docker compose up -d --no-recreate --wait nexora nexora-worker
  else
    docker compose exec -T nexora nexora-ctl retomar < /dev/null
  fi
}
resume_app() {
  if [ "$single" = nao ]; then
    # $1 tem um serviço por linha.
    docker compose start $1
  else
    docker compose exec -T nexora nexora-ctl retomar < /dev/null
  fi
}
# A fila antiga não corresponde ao banco trocado; o Nexora a recria a partir dele.
flush_queue() {
  if [ "$single" = nao ]; then
    reply="$(docker compose exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli FLUSHALL' < /dev/null)" || return 1
  else
    reply="$(docker compose exec -T nexora redis-cli FLUSHALL < /dev/null)" || return 1
  fi
  if [ "$reply" != OK ]; then
    echo "O Redis não limpou a fila: $reply" >&2
    return 1
  fi
}
