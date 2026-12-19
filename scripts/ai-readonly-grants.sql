-- Concessões de LEITURA do usuário nairim_ai_ro (assistente de IA). Idempotente:
-- pode rodar de novo a qualquer momento, em bancos que já têm o usuário.
--
--   psql "$URL_DE_ADMIN" -v ON_ERROR_STOP=1 -f scripts/ai-readonly-grants.sql
--
-- A lista é exatamente o que as ferramentas leem; o teste
-- src/infra/ai/ai-chat.integration.test.ts roda todas elas com estes GRANTs.
-- Ao criar uma ferramenta nova, acrescente aqui só o que ela precisa, aplique
-- este arquivo em cada ambiente ANTES do deploy e confira a tabela de grants
-- em docs/plataforma/assistente-ia/operacao.md.
--
-- Fora de propósito: "Company", "User", "UserGroup*", "AuditLogOutbox",
-- "OpenFinanceConnection" (tokens), "CompanyBranding", "Contact", "Document" e as tabelas "Ai*".

GRANT USAGE ON SCHEMA public TO nairim_ai_ro;
GRANT SELECT ON
  "Property", "PropertyValue", "PropertyAddress", "PropertyIptu", "Owner", "Tenant", "Lease", "Agency",
  "Transaction", "Category", "Subcategory", "Center", "Supplier", "FinancialInstitution",
  "Card", "Holiday", "LeaseNotification", "PropertyType", "Repair", "AdjustmentIndex", "AdjustmentIndexValue", "invoices", "Investment", "InvestmentTransaction", "InvestmentMonthBalance",
  "Planning", "PlanningMonth"
  TO nairim_ai_ro;
-- Endereço: só o que a busca de imóveis e o cálculo de atraso (feriados da cidade) usam.
-- CEP, complemento e coordenadas ficam de fora.
GRANT SELECT (id, street, number, district, city, state) ON "Address" TO nairim_ai_ro;
