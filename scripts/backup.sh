#!/bin/sh
# Cópia de segurança de uma instalação com Docker Compose.
# Uso: sh scripts/backup.sh [--com-midia] [pasta de destino]
# Para a API e o processamento durante a cópia e os religa no fim.
set -eu
umask 077

media=nao
destination=""
for arg in "$@"; do
  case "$arg" in
    --com-midia) media=sim ;;
    -*) echo "Opção desconhecida: $arg" >&2; exit 2 ;;
    *) destination="$arg" ;;
  esac
done
# Um destino relativo vale a partir de onde o comando foi chamado.
case "$destination" in
  "" | /*) ;;
  *) destination="$(pwd)/$destination" ;;
esac
cd "$(dirname "$0")/.."
project="$(pwd)"
destination="${destination:-$project/data/backups}"
# A cópia tem senhas: dentro do projeto, só em data/, que o Git e o build ignoram.
case "$destination/" in
  *"/../"*) echo "Informe o destino sem '..'." >&2; exit 2 ;;
  "$project/data/"*) ;;
  "$project/"*) echo "Dentro do projeto, a cópia só pode ficar em data/." >&2; exit 2 ;;
esac

# Só a imagem que já está instalada: nada é baixado nem recompilado.
export NEXORA_PULL_POLICY=never

. scripts/instalacao.sh

# restore.sh já segura a trava quando chama este script.
lock=""
if [ "${NEXORA_LOCKED:-}" != 1 ]; then
  if ! mkdir .nexora-trava 2> /dev/null; then
    echo "Há outra cópia ou restauração em andamento. Se não houver, apague a pasta .nexora-trava." >&2
    exit 1
  fi
  lock=.nexora-trava
fi

running=""
idle=nao
partial=""
finish() {
  status=$?
  trap - EXIT
  if [ -n "$running" ]; then
    # $running tem um serviço por linha.
    if ! resume_app "$running"; then
      if [ "$single" = nao ]; then
        echo "Não consegui religar o Nexora: rode 'docker compose start'." >&2
      else
        echo "Não consegui religar o Nexora: rode 'docker compose exec nexora nexora-ctl retomar'." >&2
      fi
      if [ "$status" = 0 ]; then status=1; fi
    fi
  fi
  if [ -n "${forced:-}" ] && [ "${NEXORA_LOCKED:-}" != 1 ]; then
    # O app já não subia antes da cópia: tira só a pausa posta por ela.
    in_app 'rm -f /cache/.nexora-pausado' || true
  elif [ "$idle" = sim ]; then
    # Estava desligado antes da cópia: volta a ficar.
    docker compose stop nexora
  fi
  if [ -n "$partial" ] && [ -d "$partial" ]; then
    rm -rf "$partial"
    echo "A cópia falhou e nada foi salvo." >&2
  fi
  if [ -n "$lock" ]; then rmdir "$lock"; fi
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT TERM

# O tar grava direto na pasta montada: pela saída do contêiner, o Docker também o copiaria para o log.
pack() {
  docker compose run --rm --no-deps -T -v "$partial:/copia" --entrypoint sh nexora \
    -c "umask 077 && tar -C / $2 -cf /copia/$1 $3 && chown $owner /copia/$1" < /dev/null
}
owner="$(id -u):$(id -g)"

name="nexora-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$destination"
mkdir "$destination/.parcial-$name"
partial="$destination/.parcial-$name"

was=""
if [ "$single" = sim ]; then was="$(docker compose ps --status running --services)"; fi
db_up postgres
# Separado do filtro: se o Docker falhar aqui, a cópia não pode seguir com o app escrevendo.
# Chamado por restore.sh, não para nem religa nada: quem cuida dos serviços é ele.
if [ "${NEXORA_LOCKED:-}" != 1 ]; then
  if [ "$single" = nao ]; then
    services="$(docker compose ps --status running --services)"
    running="$(printf '%s\n' "$services" | grep -E '^nexora(-worker)?$' || true)"
    if [ -n "$running" ]; then docker compose stop $running; fi
  else
    printf '%s\n' "$was" | grep -qx nexora || idle=sim
    state="$(docker compose exec -T nexora nexora-ctl estado < /dev/null)"
    if [ "$state" = ativo ]; then
      running=nexora
      stop_app
    fi
  fi
fi

version="$(in_app 'node -p "require(\"/app/apps/api/package.json\").version"')"
in_postgres pg_dump -U nexora -d nexora -Fc < /dev/null > "$partial/banco.dump"
echo "Copiando configuração e uploads..."
pack arquivos.tar '--exclude=.restaurar-*' 'config uploads'
files="banco.dump arquivos.tar"
if [ "$media" = sim ]; then
  echo "Copiando os vídeos; pode demorar..."
  pack midia.tar '--hard-dereference --exclude=.restaurar-*' media
  files="$files midia.tar"
fi
if [ -f .env ]; then
  cp .env "$partial/env"
  files="$files env"
fi
printf 'versao=%s\nmidia=%s\n' "$version" "$media" > "$partial/info.txt"
(cd "$partial" && sha256sum $files info.txt > SHA256SUMS)

mv "$partial" "$destination/$name"
echo "Cópia salva em $destination/$name"
echo "Ela contém senhas. Guarde também fora deste disco."
if [ "$media" = nao ]; then
  echo "Os vídeos NÃO foram copiados. Para incluí-los, use --com-midia."
fi
