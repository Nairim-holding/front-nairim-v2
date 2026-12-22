#!/usr/bin/env bash
# Liga o agente do WhatsApp na instalacao da iholding. Rodar na VPS, depois do
# setup-ai.sh e do deploy que aplicou a migration do agente:
#
#   cd /var/www/iholding && bash deploy/iholding/setup-whatsapp.sh
#
# Sobe a Evolution propria da iholding (rede interna, sem porta publica), grava
# as variaveis em .env.iholding e recria so o front. Nenhum segredo e impresso.
# Pode rodar de novo: mantem a chave e a senha ja gravadas.
set -euo pipefail
umask 077

cd "$(dirname "$0")/../.."
fail() { printf '%s\n' "$1" >&2; exit 1; }
[[ -f .env.iholding ]] || fail '.env.iholding nao encontrado. Rode dentro de /var/www/iholding.'

dc=(docker compose --env-file .env.iholding -f docker-compose.iholding.yml --profile whatsapp)
psql_admin() { "${dc[@]}" exec -T iholding-postgres psql -X -q -v ON_ERROR_STOP=1 -U iholding "$@"; }
query() { psql_admin -d iholding_db -tAc "$1" </dev/null | tr -d '\r'; }
env_value() { sed -n "s/^$1=//p" .env.iholding | tail -n 1 | tr -d '\r'; }
random_hex() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

env_temp=''
trap 'if [[ -n "$env_temp" ]]; then rm -f -- "$env_temp"; fi' EXIT
# Grava ligado ou desligado junto com os segredos, trocando o arquivo de uma vez.
save_env() {
  env_temp="$(mktemp .env.iholding.whatsapp.XXXXXX)"
  awk '!/^(WHATSAPP_AGENT_ENABLED|EVOLUTION_API_KEY|EVOLUTION_DB_PASSWORD)=/' .env.iholding > "$env_temp"
  printf '\nWHATSAPP_AGENT_ENABLED=%s\nEVOLUTION_API_KEY=%s\nEVOLUTION_DB_PASSWORD=%s\n' "$1" "$api_key" "$db_password" >> "$env_temp"
  chown --reference=.env.iholding "$env_temp" 2>/dev/null || true
  chmod 600 "$env_temp"
  mv -- "$env_temp" .env.iholding
  env_temp=''
}

[[ "$(env_value AI_CHAT_ENABLED)" == true ]] || fail 'O assistente de IA esta desligado. Rode antes o setup-ai.sh.'
"${dc[@]}" config --quiet
[[ "$(query "select to_regclass('public.\"WhatsappConnection\"') is not null")" == t ]] \
  || fail 'A migration do agente ainda nao foi aplicada neste banco. Aguarde o deploy terminar.'

api_key="$(env_value EVOLUTION_API_KEY)"
[[ -n "$api_key" ]] || api_key="$(random_hex 32)"
db_password="$(env_value EVOLUTION_DB_PASSWORD)"
[[ -n "$db_password" ]] || db_password="$(random_hex 24)"
enabled="$(env_value WHATSAPP_AGENT_ENABLED)"
save_env "${enabled:-false}"

[[ "$(query "select count(*) from pg_roles where rolname = 'iholding_evolution'")" != 0 ]] \
  || query 'create role iholding_evolution login'
# A senha segue pelo stdin do psql, nunca em argumento de linha de comando.
printf "\\\\set senha %s\nALTER ROLE iholding_evolution PASSWORD :'senha';\n" "$db_password" | psql_admin -d iholding_db -f -
if [[ "$(query "select count(*) from pg_database where datname = 'iholding_evolution'")" == 0 ]]; then
  query 'create database iholding_evolution owner iholding_evolution'
fi
query 'revoke connect on database iholding_evolution from public'
printf 'Banco da Evolution pronto.\n'

"${dc[@]}" build iholding-evolution
"${dc[@]}" up -d --no-build --no-deps --wait --wait-timeout 120 iholding-evolution-redis
"${dc[@]}" up -d --no-build --no-deps --wait --wait-timeout 300 iholding-evolution
printf 'Evolution da iholding no ar.\n'

save_env true
unset api_key db_password
"${dc[@]}" up -d --no-build --no-deps --wait --wait-timeout 300 iholding-front

# Confere os dois sentidos. 401 = o front recebeu e recusou a chamada sem segredo.
"${dc[@]}" exec -T iholding-front node -e '
fetch(process.env.EVOLUTION_API_URL).then((r) => r.json()).then(({ version }) => {
  const ok = process.env.WHATSAPP_AGENT_ENABLED === "true" && String(version).endsWith("-nairim");
  console.log("front -> evolution: " + version + (ok ? " ok" : " INCORRETO"));
  process.exit(ok ? 0 : 1);
}).catch(() => { console.log("front -> evolution: FALHOU"); process.exit(1); });
' </dev/null
"${dc[@]}" exec -T iholding-evolution node -e '
fetch("http://iholding-front:3000/api/whatsapp/webhook/teste", { method: "POST", body: "{}" }).then((r) => {
  console.log("evolution -> front: " + r.status + (r.status === 401 ? " ok" : " INESPERADO"));
  process.exit(r.status === 401 ? 0 : 1);
}).catch(() => { console.log("evolution -> front: FALHOU"); process.exit(1); });
' </dev/null
printf '\nPronto. O icone do WhatsApp aparece acima do botao do chat.\n'
