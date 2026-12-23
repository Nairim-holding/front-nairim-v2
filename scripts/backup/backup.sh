#!/usr/bin/env bash
# Backup automático do Nairim e da iHolding, na VPS (Linux, root).
#
#   backup.sh run                      faz o backup, testa a restauração e apaga os vencidos
#   backup.sh status                   último resultado e cópias guardadas
#   backup.sh restore ARQUIVO.dump NOVO_BANCO   restaura em um banco NOVO, sem tocar nos atuais
#
# Os bancos são descobertos na hora: empresa nova entra sozinha. Cada banco vira
# um arquivo. Ver docs/plataforma/backups/_index.md.
set -Eeuo pipefail
umask 077

ROOT="${BACKUP_ROOT:-/var/backups/nairim-iholding}"
KEEP_DAYS=14
KEEP_MONTHS=6

# sistema|contêiner PostgreSQL|usuário|banco central (vazio = servidor sem empresas)
POSTGRES=(
  'nairim|nairim-postgres|nairim|nairim_db'
  'nairim|nairim-evolution-postgres|evolution|'
  'iholding|iholding-iholding-postgres-1|iholding|iholding_db'
)
MONGO=('nairim|nairim-mongodb-logs-prod' 'iholding|iholding-iholding-mongodb-1')
MINIO=('nairim|nairim-minio' 'iholding|iholding-iholding-minio-1')
# Sem estes arquivos, chaves cifradas no banco (IA, WhatsApp) não abrem depois de restaurar.
ENV_FILES=('nairim|/var/www/front-nairim-v2/.env' 'iholding|/var/www/iholding/.env.iholding')

TEST_CONTAINER="nairim-backup-teste-$$"
work=''

log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
fail() { log "ERRO: $*" >&2; exit 1; }

finish() {
  local code=$?
  docker rm -f "$TEST_CONTAINER" >/dev/null 2>&1 || true
  if [[ $code -ne 0 ]]; then
    [[ -n "$work" && -d "$work" ]] && rm -rf -- "$work"
    printf 'FALHOU %s\n' "$(date '+%F %T')" > "$ROOT/ultimo-resultado"
    log 'Backup FALHOU. As cópias anteriores foram mantidas.' >&2
  fi
}

psql_in() { docker exec "$1" psql -X -v ON_ERROR_STOP=1 -U "$2" -d "$3" -Atc "$4" < /dev/null; }

dump_postgres() {
  local system container user central database folder
  IFS='|' read -r system container user central <<< "$1"
  folder="$work/$system/postgres/$container"
  mkdir -p "$folder"
  docker inspect -f '{{.Image}}' "$container" > "$folder/imagem.txt"
  docker exec "$container" pg_dumpall -U "$user" --globals-only < /dev/null > "$folder/usuarios.sql"
  local databases
  databases="$(psql_in "$container" "$user" postgres "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres' ORDER BY 1")"
  [[ -n "$databases" ]] || fail "nenhum banco encontrado em $container"
  for database in $databases; do
    docker exec "$container" pg_dump -U "$user" -Fc "$database" < /dev/null > "$folder/$database.dump"
  done
  # Toda empresa registrada precisa ter o arquivo dela.
  if [[ -n "$central" ]]; then
    for database in $(psql_in "$container" "$user" "$central" 'SELECT database_name FROM "CompanyDatabase" ORDER BY 1'); do
      [[ -s "$folder/$database.dump" ]] || fail "a empresa do banco $database ficou sem backup"
    done
  fi
  log "$container: $(wc -w <<< "$databases") bancos copiados"
}

dump_mongo() {
  local system container
  IFS='|' read -r system container <<< "$1"
  # shellcheck disable=SC2016 # as variáveis são do contêiner
  docker exec "$container" sh -ec 'mongodump --quiet --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --archive --gzip' \
    < /dev/null > "$work/$system/logs-mongodb.archive.gz"
  [[ $(stat -c %s "$work/$system/logs-mongodb.archive.gz") -gt 100 ]] || fail "backup dos logs vazio em $container"
  log "$container: logs copiados"
}

# Arquivos que não mudaram viram hardlink da cópia anterior: cada dia é completo sem ocupar o espaço de novo.
copy_files() {
  local system container source previous
  IFS='|' read -r system container <<< "$1"
  source="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$container")"
  [[ -d "$source" ]] || fail "pasta de arquivos de $container não encontrada"
  previous="$(latest)"
  local options=(-a --exclude '/.minio.sys/tmp/')
  [[ -n "$previous" && -d "$previous/$system/arquivos" ]] && options+=(--link-dest="$previous/$system/arquivos")
  # 24 = arquivo removido durante a cópia (alguém apagou um documento nesse instante).
  rsync "${options[@]}" "$source/" "$work/$system/arquivos/" || [[ $? -eq 24 ]]
  log "$container: $(find "$work/$system/arquivos" -name xl.meta -not -path '*/.minio.sys/*' | wc -l) arquivos enviados copiados"
}

latest() { find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' | sort | tail -n 1; }

# Restaura cada arquivo em um PostgreSQL descartável, sem rede, e confere as tabelas.
test_restore() {
  local folder image dump expected restored total=0
  for folder in "$work"/*/postgres/*/; do
    image="$(< "${folder}imagem.txt")"
    docker run -d --rm --name "$TEST_CONTAINER" --network none --memory 768m \
      -e POSTGRES_HOST_AUTH_METHOD=trust "$image" -c fsync=off -c synchronous_commit=off >/dev/null
    # pelo TCP: o servidor temporário da inicialização só atende no socket
    for _ in $(seq 60); do docker exec "$TEST_CONTAINER" pg_isready -q -h 127.0.0.1 -U postgres && break; sleep 1; done
    for dump in "$folder"*.dump; do
      docker exec "$TEST_CONTAINER" createdb -U postgres -T template0 teste
      docker exec -i "$TEST_CONTAINER" pg_restore -U postgres -d teste --no-owner --no-privileges --exit-on-error < "$dump" \
        || fail "a cópia $(basename "$dump") não restaura"
      expected="$(docker exec -i "$TEST_CONTAINER" pg_restore -l < "$dump" | grep -c ' TABLE DATA ' || true)"
      restored="$(psql_in "$TEST_CONTAINER" postgres teste "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog','information_schema')")"
      [[ "$expected" -eq "$restored" ]] || fail "$(basename "$dump"): $restored de $expected tabelas restauradas"
      docker exec "$TEST_CONTAINER" dropdb -U postgres teste
      total=$((total + 1))
    done
    docker rm -f "$TEST_CONTAINER" >/dev/null
    # --rm já pode estar removendo: espera o nome ficar livre
    while docker inspect "$TEST_CONTAINER" >/dev/null 2>&1; do sleep 0.2; done
  done
  log "teste de restauração: $total bancos restaurados sem erro"
}

# Guarda os 14 dias mais recentes e a primeira cópia de cada um dos últimos 6 meses.
remove_expired() {
  local all keep folder
  all="$(find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' | sort)"
  keep="$(cut -c1-8 <<< "$all" | sort -u | tail -n "$KEEP_DAYS" | while read -r day; do grep "^$day" <<< "$all"; done
    awk '!seen[substr($0,1,6)]++' <<< "$all" | tail -n "$KEEP_MONTHS")"
  while read -r folder; do
    [[ -n "$folder" ]] || continue
    grep -qx "$folder" <<< "$keep" || { rm -rf -- "${ROOT:?}/$folder"; log "cópia vencida removida: $folder"; }
  done <<< "$all"
}

run() {
  mkdir -p "$ROOT"
  chmod 700 "$ROOT"
  exec 9> "$ROOT/.trava"
  flock -n 9 || fail 'já existe um backup em andamento'
  trap finish EXIT
  rm -rf -- "$ROOT"/.parcial-*
  local stamp item system file
  stamp="$(date +%Y%m%d-%H%M%S)"
  work="$ROOT/.parcial-$stamp"
  mkdir -p "$work"
  for item in "${POSTGRES[@]}"; do dump_postgres "$item"; done
  for item in "${MONGO[@]}"; do dump_mongo "$item"; done
  for item in "${MINIO[@]}"; do copy_files "$item"; done
  for item in "${ENV_FILES[@]}"; do IFS='|' read -r system file <<< "$item"; cp -- "$file" "$work/$system/configuracao.env"; done
  test_restore
  (cd "$work" && find . -type f ! -path '*/arquivos/*' ! -name SHA256SUMS -exec sha256sum {} + > SHA256SUMS)
  mv -- "$work" "$ROOT/$stamp"
  work=''
  remove_expired
  printf 'OK %s %s\n' "$(date '+%F %T')" "$stamp" > "$ROOT/ultimo-resultado"
  log "Backup concluído: $ROOT/$stamp ($(du -sh "$ROOT/$stamp" | cut -f1); total guardado $(du -sh "$ROOT" | cut -f1))"
}

status() {
  cat "$ROOT/ultimo-resultado" 2>/dev/null || echo 'Nenhum backup feito ainda.'
  find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' 2>/dev/null | sort
}

restore() {
  local dump="${1:-}" target="${2:-}" container item user=''
  [[ -s "$dump" && "$target" =~ ^[a-z][a-z0-9_]{0,62}$ ]] || fail 'uso: backup.sh restore ARQUIVO.dump NOVO_BANCO (minúsculas, números e _)'
  container="$(basename "$(dirname "$(realpath "$dump")")")"
  for item in "${POSTGRES[@]}"; do
    [[ "$(cut -d'|' -f2 <<< "$item")" == "$container" ]] && user="$(cut -d'|' -f3 <<< "$item")"
  done
  [[ -n "$user" ]] || fail "servidor de origem desconhecido: $container"
  [[ -z "$(psql_in "$container" "$user" postgres "SELECT 1 FROM pg_database WHERE datname = '$target'")" ]] || fail "o banco $target já existe; escolha outro nome"
  docker exec "$container" createdb -U "$user" -T template0 "$target"
  psql_in "$container" "$user" postgres "REVOKE CONNECT, TEMPORARY ON DATABASE \"$target\" FROM PUBLIC" >/dev/null
  docker exec -i "$container" pg_restore -U "$user" -d "$target" --exit-on-error < "$dump"
  log "Restaurado em $target ($container). Os bancos em uso não foram alterados."
}

case "${1:-}" in
  run) run ;;
  status) status ;;
  restore) shift; restore "$@" ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
