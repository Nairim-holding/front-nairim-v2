#!/usr/bin/env bash
# Cópia externa do backup no Bunny Storage, criptografada. Na VPS (Linux, root).
#
#   externo.sh run       envia a última cópia local e apaga as vencidas do Bunny
#   externo.sh status    último envio e cópias guardadas no Bunny
#
# Roda sozinho depois do backup.sh (OnSuccess do nairim-backup.service). A chave
# deste repositório só tranca: a que abre fica fora do servidor, com o responsável.
# Ver docs/plataforma/backups/_index.md.
set -Eeuo pipefail
umask 077

ROOT="${BACKUP_ROOT:-/var/backups/nairim-iholding}"
CONFIG="${BACKUP_BUNNY_CONFIG:-/etc/nairim-backup/bunny.env}"
PUBLIC_KEY="$(dirname "$(realpath "$0")")/chave-publica.asc"
RESULT="$ROOT/ultimo-envio-externo"
SYSTEMS=(nairim iholding)
KEEP_DAYS=14
KEEP_MONTHS=6
work=''

log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
fail() { log "ERRO: $*" >&2; exit 1; }

finish() {
  local code=$?
  [[ -n "$work" && -d "$work" ]] && rm -rf -- "$work"
  if [[ $code -ne 0 ]]; then
    printf 'FALHOU %s\n' "$(date '+%F %T')" > "$RESULT"
    log 'Envio externo FALHOU. A cópia local e as já enviadas foram mantidas.' >&2
  fi
}

load_config() {
  if [[ ! -f "$CONFIG" ]]; then
    log "Envio externo não configurado ($CONFIG não existe). Só a cópia local está ativa."
    exit 0
  fi
  # shellcheck disable=SC1090 # arquivo local, só do root
  source "$CONFIG"
  [[ "${BUNNY_ENDPOINT:-}" =~ ^https?://[A-Za-z0-9.:-]+$ && -n "${BUNNY_ZONE:-}" && -n "${BUNNY_PASSWORD:-}" ]] \
    || fail "preencha BUNNY_ENDPOINT, BUNNY_ZONE e BUNNY_PASSWORD em $CONFIG"
}

# A senha vai pela entrada padrão, para não aparecer na lista de processos.
bunny() {
  local path="$1"; shift
  printf 'header = "AccessKey: %s"\n' "$BUNNY_PASSWORD" | curl --config - --silent --show-error --fail \
    --retry 3 --retry-delay 5 --connect-timeout 20 "$@" "$BUNNY_ENDPOINT/$BUNNY_ZONE/$path"
}

# Cada sistema tem sua pasta na zona. Uma linha por arquivo: nome, tamanho e SHA-256 calculado pelo Bunny.
remote_files() {
  bunny "$1/" --header 'Accept: application/json' | python3 -c '
import json, re, sys
for f in json.load(sys.stdin):
    if not f["IsDirectory"] and re.fullmatch(r"\d{8}-\d{6}-[a-z]+\.tar\.gpg", f["ObjectName"]):
        print(f["ObjectName"], f["Length"], f.get("Checksum") or "-")' | tr -d '\r' | sort
}

send() {
  local system="$1" copy="$2" name file checksum size
  name="$(basename "$copy")-$system.tar.gpg"
  file="$work/$name"
  [[ -d "$copy/$system" ]] || fail "a cópia $copy não tem $system"
  tar -C "$copy" -cf - "$system" SHA256SUMS \
    | gpg --homedir "$work/gpg" --batch --quiet --no-tty --trust-model always \
        --recipient-file "$PUBLIC_KEY" --encrypt --output "$file"
  checksum="$(sha256sum "$file" | cut -d' ' -f1 | tr '[:lower:]' '[:upper:]')"
  size="$(stat -c %s "$file")"
  # O Bunny recusa o arquivo se ele chegar diferente do checksum.
  bunny "$system/$name" --output /dev/null --upload-file "$file" --max-time 3000 \
    --header "Checksum: $checksum" --header 'Content-Type: application/octet-stream'
  remote_files "$system" | grep -qix "$name $size $checksum" || fail "$name não foi confirmado no Bunny"
  rm -f -- "$file"
  log "$system: enviado e conferido ($((size / 1048576)) MB)"
}

# Mesma regra da cópia local: 14 dias mais recentes e a primeira de cada um dos 6 últimos meses.
remove_expired() {
  local system="$1" all stamps keep name
  all="$(remote_files "$system" | cut -d' ' -f1)"
  stamps="$(cut -c1-15 <<< "$all" | sort -u)"
  keep="$(cut -c1-8 <<< "$stamps" | sort -u | tail -n "$KEEP_DAYS" | while read -r day; do grep "^$day" <<< "$stamps"; done
    awk '!seen[substr($0,1,6)]++' <<< "$stamps" | tail -n "$KEEP_MONTHS")"
  while read -r name; do
    [[ -n "$name" ]] || continue
    grep -qx "${name:0:15}" <<< "$keep" || { bunny "$system/$name" --request DELETE --output /dev/null; log "cópia vencida removida do Bunny: $system/$name"; }
  done <<< "$all"
}

run() {
  local copy system
  load_config
  trap finish EXIT
  copy="$(find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' | sort | tail -n 1)"
  [[ -n "$copy" ]] || fail 'não há cópia local para enviar'
  rm -rf -- "$ROOT"/.envio-*
  work="$ROOT/.envio-$$"
  mkdir -p "$work/gpg"
  for system in "${SYSTEMS[@]}"; do send "$system" "$copy"; done
  for system in "${SYSTEMS[@]}"; do remove_expired "$system"; done
  printf 'OK %s %s\n' "$(date '+%F %T')" "$(basename "$copy")" > "$RESULT"
  log "Cópia externa concluída: $(basename "$copy")"
}

status() {
  local system
  cat "$RESULT" 2>/dev/null || echo 'Nenhum envio externo feito ainda.'
  load_config
  for system in "${SYSTEMS[@]}"; do
    remote_files "$system" | awk -v folder="$system" '{ printf "%s/%s  %d MB\n", folder, $1, $2 / 1048576 }'
  done
}

case "${1:-}" in
  run) run ;;
  status) status ;;
  *) sed -n '2,9p' "$0"; exit 2 ;;
esac
