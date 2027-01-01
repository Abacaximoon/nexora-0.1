#!/bin/sh
# Restaura uma cópia feita por backup.sh. Substitui o banco, a configuração e os uploads.
# Uso: sh scripts/restore.sh [--sim] PASTA_DA_COPIA
#      sh scripts/restore.sh --desfazer   volta ao estado anterior a uma restauração pendente
#      sh scripts/restore.sh --concluir   mantém o restaurado e descarta o anterior
#
# Uma restauração fica "pendente" enquanto existir o banco nexora_anterior. O banco e os arquivos
# anteriores só são descartados depois que o Nexora sobe com os novos.
set -eu
umask 077

mode=restaurar
confirmed=nao
source=""
for arg in "$@"; do
  case "$arg" in
    --sim) confirmed=sim ;;
    --desfazer) mode=desfazer ;;
    --concluir) mode=concluir ;;
    -*) echo "Opção desconhecida: $arg" >&2; exit 2 ;;
    *) source="$arg" ;;
  esac
done
if [ "$mode" = restaurar ]; then
  if [ -z "$source" ]; then
    echo "Informe a pasta da cópia: sh scripts/restore.sh PASTA" >&2
    exit 2
  fi
  source="$(cd "$source" && pwd)"
fi
cd "$(dirname "$0")/.."
export NEXORA_PULL_POLICY=never

# A cópia é montada no contêiner em /copia, só para leitura.
from_copy() {
  docker compose run --rm --no-deps -T -v "$source:/copia:ro" --entrypoint sh nexora -c "$1" < /dev/null
}
sql() {
  in_postgres psql -U nexora -d "$1" -v ON_ERROR_STOP=1 -tAc "$2" < /dev/null
}
# Preenche "databases". Falha na consulta não pode ser lida como "o banco não existe".
list_databases() {
  databases="$(sql postgres 'SELECT datname FROM pg_database')"
}
has_database() {
  printf '%s\n' "$databases" | grep -qx "$1"
}
drop_database() {
  in_postgres dropdb -U nexora --if-exists --force "$1" < /dev/null
}
rename_database() {
  sql postgres "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$1' AND pid <> pg_backend_pid()" > /dev/null
  sql postgres "ALTER DATABASE $1 RENAME TO $2"
}
clean_staging='rm -rf /config/.restaurar-* /uploads/.restaurar-*
if [ -d /media/.restaurar-novo ]; then rm -rf /media/.restaurar-novo; fi'

# Devolve os arquivos anteriores. Pode ser repetido: o marcador sai antes de começar a devolução,
# para que uma segunda passada não apague o que já voltou.
# Começada a volta, --concluir deixa de valer: os arquivos restaurados podem estar pela metade.
undo_files='set -e
touch /config/.restaurar-desfazendo
for dir in /config /uploads; do
  old="$dir/.restaurar-antigo"
  [ -d "$old" ] || continue
  if [ -f "$dir/.restaurar-trocando" ]; then
    find "$dir" -mindepth 1 -maxdepth 1 ! -name ".restaurar-*" -exec rm -rf {} +
    rm "$dir/.restaurar-trocando"
  fi
  find "$old" -mindepth 1 -maxdepth 1 -exec mv -t "$dir" {} +
  rmdir "$old"
done'

# Volta ao estado anterior, olhando o que de fato existe. Arquivos primeiro, banco por último:
# enquanto nexora_anterior existir, a restauração continua pendente.
recover() {
  stop_app || return 1
  list_databases || return 1
  if has_database nexora_anterior; then
    in_app "$undo_files" || return 1
    drop_database nexora || return 1
    rename_database nexora_anterior nexora || return 1
    flush_queue || return 1
  fi
  # O que foi preparado e não entrou em uso. Sobras não impedem o Nexora de voltar.
  drop_database nexora_restaura
  in_app "$clean_staging"
  return 0
}

# Só há o que concluir se o banco e as pastas foram mesmo trocados.
swapped='[ ! -e /config/.restaurar-desfazendo ] || exit 1
for dir in /config /uploads; do
  [ -d "$dir/.restaurar-antigo" ] && [ -f "$dir/.restaurar-trocando" ] || exit 1
  [ -z "$(ls -A "$dir/.restaurar-novo" 2>/dev/null)" ] || exit 1
done'

# O ponto sem volta é um único comando: renomear o banco anterior.
conclude() {
  drop_database nexora_descartar || return 1
  rename_database nexora_anterior nexora_descartar || return 1
  drop_database nexora_descartar && in_app "$clean_staging" \
    || echo "Restaurado, mas sobraram arquivos temporários da troca." >&2
  return 0
}

fail() {
  echo "$1 Nada foi alterado." >&2
  exit 1
}
# Os dados já estão como pedido; só o app não subiu.
fail_start() {
  echo "$1, mas o Nexora não subiu. Veja 'docker compose logs nexora nexora-worker'." >&2
  exit 1
}

if [ "$mode" = restaurar ]; then
  for file in banco.dump arquivos.tar info.txt SHA256SUMS; do
    [ -f "$source/$file" ] || fail "Cópia incompleta: falta $file."
  done
  saved="$(sed -n 's/^versao=//p' "$source/info.txt")"
  media="$(sed -n 's/^midia=//p' "$source/info.txt")"
  required="banco.dump arquivos.tar info.txt"
  case "$media" in
    sim) required="$required midia.tar" ;;
    nao) [ ! -f "$source/midia.tar" ] || fail "Há um midia.tar que não faz parte desta cópia." ;;
    *) fail "info.txt inválido." ;;
  esac
  for file in $required; do
    grep -Eq "^[0-9a-f]{64} [ *]$file\$" "$source/SHA256SUMS" || fail "A cópia está corrompida: $file sem conferência."
  done
  (cd "$source" && sha256sum -c SHA256SUMS > /dev/null) || fail "A cópia está corrompida."
fi

if ! mkdir .nexora-trava 2> /dev/null; then
  fail "Há outra cópia ou restauração em andamento (se não houver, apague a pasta .nexora-trava)."
fi

stopped=nao
saved_current=nao
starting=nao
finished=nao

finish() {
  status=$?
  trap - EXIT
  # Um segundo Ctrl+C não pode interromper a recuperação.
  trap '' INT TERM
  set +e
  if [ "$finished" = nao ] && [ "$stopped" = sim ]; then
    if [ "$starting" = sim ]; then
      # O Nexora já pode ter recebido dados: desfazer sozinho os perderia.
      echo "A cópia foi restaurada, mas o Nexora não subiu por completo. O estado anterior continua guardado." >&2
      echo "Veja 'docker compose logs nexora nexora-worker' e escolha:" >&2
      echo "  sh scripts/restore.sh --concluir   mantém o restaurado" >&2
      echo "  sh scripts/restore.sh --desfazer   volta ao estado anterior" >&2
    elif recover; then
      echo "A restauração falhou. O banco e os arquivos anteriores continuam valendo." >&2
      resume_app "nexora nexora-worker"
    else
      echo "A restauração falhou e não consegui desfazer. O Nexora ficou parado." >&2
      echo "Resolva a causa e rode: sh scripts/restore.sh --desfazer" >&2
      if [ "$saved_current" = sim ]; then
        echo "Há também uma cópia do estado anterior em data/backups/antes-de-restaurar." >&2
      fi
    fi
  fi
  rmdir .nexora-trava
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT TERM

. scripts/instalacao.sh
db_up postgres redis

if [ "$mode" != restaurar ]; then
  list_databases
  has_database nexora_anterior || fail "Não há restauração pendente."
  if [ "$mode" = desfazer ]; then
    recover || { echo "Não consegui desfazer. O Nexora ficou parado." >&2; exit 1; }
    wait_app || fail_start "O estado anterior voltou"
    echo "Estado anterior de volta."
  else
    if ! has_database nexora || has_database nexora_restaura || ! in_app "$swapped"; then
      fail "A troca não terminou, então não há o que manter. Use --desfazer."
    fi
    stop_app
    flush_queue
    conclude
    wait_app || fail_start "A restauração foi concluída"
    echo "Restauração concluída."
  fi
  finished=sim
  exit 0
fi

list_databases
if has_database nexora_anterior; then
  fail "Há uma restauração pendente. Use --concluir ou --desfazer antes."
fi

current="$(in_app 'node -p "require(\"/app/apps/api/package.json\").version"')"
# No "sort -V", "~" vem antes: assim uma beta conta como anterior à versão final.
newest="$(printf '%s\n%s\n' "$saved" "$current" | sed 's/-/~/' | sort -V | tail -n 1)"
if [ "$newest" != "$(printf '%s\n' "$current" | sed 's/-/~/')" ]; then
  fail "A cópia é da versão $saved e a instalada é a $current. Atualize o Nexora antes."
fi

if [ "$confirmed" = nao ]; then
  echo "O banco, a configuração e os uploads atuais serão substituídos pela cópia da versão $saved."
  echo "Vídeos que já existem não são alterados. Todos precisarão entrar de novo."
  printf 'Digite "restaurar" para continuar: '
  read -r answer || answer=""
  [ "$answer" = restaurar ] || fail "Confirmação não recebida."
fi

stopped=sim
stop_app
NEXORA_LOCKED=1 sh scripts/backup.sh "$(pwd)/data/backups/antes-de-restaurar"
saved_current=sim

# 1. Tudo é montado ao lado do que está em uso. Sem restauração pendente, sobras podem sair.
drop_database nexora_descartar
drop_database nexora_restaura
in_app "$clean_staging"
in_postgres createdb -U nexora nexora_restaura < /dev/null
in_postgres pg_restore -U nexora -d nexora_restaura --no-owner --exit-on-error < "$source/banco.dump"
# Sessões encerradas depois da cópia não podem voltar a valer.
sql nexora_restaura 'DELETE FROM "Session"'
in_app 'mkdir /config/.restaurar-novo /uploads/.restaurar-novo'
for dir in config uploads; do
  from_copy "tar -C /$dir/.restaurar-novo --strip-components=1 -xpf /copia/arquivos.tar $dir"
done

# Os vídeos só são acrescentados. O que falta é extraído à parte e só então movido para o lugar,
# para que uma interrupção não deixe um vídeo pela metade no caminho definitivo.
if [ "$media" = sim ]; then
  from_copy 'set -e
mkdir /media/.restaurar-novo
tar --quoting-style=literal -tf /copia/midia.tar > /tmp/todos
while IFS= read -r entry; do
  entry="${entry%/}"
  case "$entry" in media/*) if [ ! -e "/$entry" ] && [ ! -L "/$entry" ]; then printf "%s\n" "$entry"; fi ;; esac
done < /tmp/todos > /tmp/faltam
if [ -s /tmp/faltam ]; then
  tar -C /media/.restaurar-novo --strip-components=1 --no-recursion --verbatim-files-from -xpf /copia/midia.tar -T /tmp/faltam
fi
while IFS= read -r entry; do
  staged="/media/.restaurar-novo/${entry#media/}"
  if [ -d "$staged" ] && [ ! -L "$staged" ]; then
    if [ ! -d "/$entry" ]; then
      mkdir "/$entry"
      chown --reference="$staged" "/$entry"
      chmod --reference="$staged" "/$entry"
    fi
  else
    mv -n "$staged" "/$entry"
  fi
done < /tmp/faltam
rm -rf /media/.restaurar-novo'
fi

# 2. Troca. Os anteriores ficam guardados até o Nexora subir.
rename_database nexora nexora_anterior
rename_database nexora_restaura nexora
in_app 'set -e
for dir in /config /uploads; do
  mkdir "$dir/.restaurar-antigo"
  find "$dir" -mindepth 1 -maxdepth 1 ! -name ".restaurar-*" -exec mv -t "$dir/.restaurar-antigo" {} +
  touch "$dir/.restaurar-trocando"
  find "$dir/.restaurar-novo" -mindepth 1 -maxdepth 1 -exec mv -t "$dir" {} +
done'
flush_queue

starting=sim
wait_app

# 3. Só agora os anteriores são descartados.
conclude
finished=sim
echo "Restauração concluída."
