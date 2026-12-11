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
-- A lista de tabelas é exatamente o que as ferramentas leem; o teste
-- src/infra/ai/ai-chat.integration.test.ts roda todas elas com estes GRANTs.
-- Ao criar uma ferramenta nova, acrescente aqui só o que ela precisa.
--
-- Fora de propósito: "Company", "User", "UserGroup*", "AuditLogOutbox",
-- "OpenFinanceConnection" (tokens), "CompanyBranding", "Contact", "Document" e as tabelas "Ai*".

CREATE ROLE nairim_ai_ro LOGIN PASSWORD :'ai_ro_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS CONNECTION LIMIT 5;
ALTER ROLE nairim_ai_ro SET default_transaction_read_only = on;
ALTER ROLE nairim_ai_ro SET statement_timeout = '3s';
ALTER ROLE nairim_ai_ro SET lock_timeout = '1s';
ALTER ROLE nairim_ai_ro SET idle_in_transaction_session_timeout = '10s';
GRANT CONNECT ON DATABASE :"db_name" TO nairim_ai_ro;

GRANT USAGE ON SCHEMA public TO nairim_ai_ro;
GRANT SELECT ON
  "Property", "PropertyValue", "PropertyAddress", "Owner", "Tenant", "Lease", "Agency",
  "Transaction", "Category", "Subcategory", "Center", "Supplier", "FinancialInstitution",
  "Card", "Holiday", "LeaseNotification"
  TO nairim_ai_ro;
-- O cálculo de atraso usa só cidade e UF do endereço (para os feriados).
GRANT SELECT (id, city, state) ON "Address" TO nairim_ai_ro;
