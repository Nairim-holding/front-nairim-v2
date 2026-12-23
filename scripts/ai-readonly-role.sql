-- Usuário de banco SOMENTE LEITURA do assistente de IA.
--
-- Executar uma vez em cada banco, depois da migration 20261211000000_ai_chat_assistant,
-- com um usuário que possa criar roles:
--
--   psql "$URL_DE_ADMIN" -v ON_ERROR_STOP=1 -v db_name=NOME_DO_BANCO -v ai_ro_password='SENHA_FORTE' \
--        -f scripts/ai-readonly-role.sql
--
-- Depois, no .env do servidor (nunca no Git):
--   AI_DATABASE_URL=postgresql://nairim_ai_ro:SENHA_FORTE@HOST:5432/NOME_DO_BANCO
--
-- As concessões de leitura ficam em scripts/ai-readonly-grants.sql (incluído no fim).
-- Em bancos que já têm o usuário, rode só aquele arquivo.

CREATE ROLE nairim_ai_ro LOGIN PASSWORD :'ai_ro_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS CONNECTION LIMIT 20;
ALTER ROLE nairim_ai_ro SET default_transaction_read_only = on;
ALTER ROLE nairim_ai_ro SET statement_timeout = '3s';
ALTER ROLE nairim_ai_ro SET lock_timeout = '1s';
ALTER ROLE nairim_ai_ro SET idle_in_transaction_session_timeout = '10s';
GRANT CONNECT ON DATABASE :"db_name" TO nairim_ai_ro;

-- Leitura: tabelas e colunas que as ferramentas usam (arquivo à parte, reaplicável).
\ir ai-readonly-grants.sql
