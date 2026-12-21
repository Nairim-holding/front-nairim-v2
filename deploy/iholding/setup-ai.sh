#!/usr/bin/env bash
# Liga o Assistente de Dados na instalacao da iholding. Rodar na VPS, depois do
# deploy que aplicou a migration do assistente:
#
#   cd /var/www/iholding && bash deploy/iholding/setup-ai.sh
#
# Cria o usuario somente leitura do banco, pede a chave da DeepSeek (sem mostrar
# na tela), grava as variaveis em .env.iholding e recria so o front. Nenhum
# segredo e impresso. Pode rodar de novo: mantem a chave e a senha ja gravadas.
set -euo pipefail
umask 077

cd "$(dirname "$0")/../.."
fail() { printf '%s\n' "$1" >&2; exit 1; }
[[ -f .env.iholding ]] || fail '.env.iholding nao encontrado. Rode dentro de /var/www/iholding.'
[[ -f scripts/ai-readonly-role.sql && -f scripts/ai-readonly-grants.sql ]] || fail 'Scripts SQL do assistente nao encontrados. Atualize o checkout.'
grep -q 'AI_CHAT_ENABLED' docker-compose.iholding.yml || fail 'Este checkout ainda nao tem o assistente. Publique a branch iholding antes.'

dc=(docker compose --env-file .env.iholding -f docker-compose.iholding.yml)
"${dc[@]}" config --quiet
db() { "${dc[@]}" exec -T iholding-postgres psql -X -q -v ON_ERROR_STOP=1 -U iholding -d iholding_db "$@"; }
# Consultas avulsas leem de /dev/null para nao consumir o que foi digitado no terminal.
query() { db -tAc "$1" </dev/null | tr -d '\r'; }
env_value() { sed -n "s/^$1=//p" .env.iholding | tail -n 1 | tr -d '\r'; }
random_hex() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

[[ "$(query "select to_regclass('public.\"AiSettings\"') is not null")" == t ]] \
  || fail 'A migration do assistente ainda nao foi aplicada neste banco. Aguarde o deploy terminar.'

api_key="$(env_value DEEPSEEK_API_KEY)"
if [[ -z "$api_key" ]]; then
  read -rsp 'Cole a chave da API DeepSeek e tecle Enter (nao aparece na tela): ' api_key || true
  printf '\n'
  api_key="${api_key//[$' \t\r\n']/}"
  [[ "$api_key" =~ ^[A-Za-z0-9._-]{20,}$ ]] || fail 'Chave vazia ou com caracteres inesperados. Nada foi alterado.'
  # O cabecalho vai por stdin para a chave nao aparecer na lista de processos.
  status="$(printf 'Authorization: Bearer %s\n' "$api_key" \
    | curl -sS -o /dev/null -w '%{http_code}' --max-time 20 -H @- https://api.deepseek.com/models || true)"
  case "$status" in
    200) printf 'Chave aceita pela DeepSeek.\n' ;;
    401|403) fail 'A DeepSeek recusou a chave. Nada foi alterado.' ;;
    *) printf 'Aviso: nao consegui conferir a chave agora (HTTP %s). Sigo com a chave informada.\n' "${status:-sem resposta}" ;;
  esac
fi

role_exists="$(query "select count(*) from pg_roles where rolname = 'nairim_ai_ro'")"
db_url="$(env_value AI_DATABASE_URL)"
if [[ "$role_exists" == 0 ]]; then
  password="$(random_hex 24)"
  # A senha segue pelo stdin do psql, nunca em argumento de linha de comando.
  {
    printf '\\set db_name iholding_db\n\\set ai_ro_password %s\n' "$password"
    sed '/^\\ir /d' scripts/ai-readonly-role.sql
    printf '\n'
    cat scripts/ai-readonly-grants.sql
  } | db -1 -f -
  db_url="postgresql://nairim_ai_ro:$password@iholding-postgres:5432/iholding_db"
  printf 'Usuario somente leitura criado.\n'
else
  db -1 -f - < scripts/ai-readonly-grants.sql
  if [[ -z "$db_url" ]]; then
    password="$(random_hex 24)"
    printf "\\\\set ai_ro_password %s\nALTER ROLE nairim_ai_ro PASSWORD :'ai_ro_password';\n" "$password" | db -f -
    db_url="postgresql://nairim_ai_ro:$password@iholding-postgres:5432/iholding_db"
  fi
  printf 'Usuario somente leitura ja existia; permissoes de leitura reaplicadas.\n'
fi

cache_secret="$(env_value AI_CACHE_KEY_SECRET)"
[[ -n "$cache_secret" ]] || cache_secret="$(random_hex 32)"
# Trocar esta chave invalida as chaves de modelos ja salvas em Configuracoes.
keys_secret="$(env_value AI_KEYS_ENCRYPTION_KEY)"
[[ -n "$keys_secret" ]] || keys_secret="$(random_hex 32)"

env_temp="$(mktemp .env.iholding.ai.XXXXXX)"
trap 'rm -f -- "$env_temp"' EXIT
awk '!/^(AI_CHAT_ENABLED|DEEPSEEK_API_KEY|AI_DATABASE_URL|AI_CACHE_KEY_SECRET|AI_KEYS_ENCRYPTION_KEY)=/' .env.iholding > "$env_temp"
printf '\nAI_CHAT_ENABLED=true\nDEEPSEEK_API_KEY=%s\nAI_DATABASE_URL=%s\nAI_CACHE_KEY_SECRET=%s\nAI_KEYS_ENCRYPTION_KEY=%s\n' \
  "$api_key" "$db_url" "$cache_secret" "$keys_secret" >> "$env_temp"
chown --reference=.env.iholding "$env_temp" 2>/dev/null || true
chmod 600 "$env_temp"
mv -- "$env_temp" .env.iholding
unset api_key password db_url cache_secret keys_secret
printf 'Variaveis gravadas em .env.iholding.\n'

"${dc[@]}" up -d --no-build --no-deps --wait --wait-timeout 300 iholding-front

# Confere de dentro do app: variaveis presentes e banco acessivel com o usuario somente leitura.
"${dc[@]}" exec -T iholding-front node -e '
const ok = process.env.AI_CHAT_ENABLED === "true"
  && ["DEEPSEEK_API_KEY", "AI_DATABASE_URL", "AI_CACHE_KEY_SECRET", "AI_KEYS_ENCRYPTION_KEY"].every((name) => process.env[name]);
console.log("variaveis no app: " + (ok ? "ok" : "INCOMPLETAS"));
process.exit(ok ? 0 : 1);
' </dev/null
query "set role nairim_ai_ro; select 'leitura do assistente: ok (' || count(*) || ' imoveis visiveis ao papel)' from \"Property\";"
printf '\nPronto. Agora um administrador abre o assistente no sistema e aceita os termos de uso.\n'
