-- Banco próprio por empresa. Ver docs/plataforma/bancos-por-empresa/_index.md.
--
-- Só cria estrutura: enquanto "CompanyDatabase" estiver vazia nada muda, e a
-- versão anterior do sistema continua funcionando com esta migration aplicada.

-- Uma linha = os dados de negócio da empresa ficam no banco `database_name`.
-- Sem linha = ficam neste banco (central), como sempre foi.
CREATE TABLE "CompanyDatabase" (
    "company_id" TEXT NOT NULL,
    "database_name" VARCHAR(63) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activated_at" TIMESTAMP(3),
    CONSTRAINT "CompanyDatabase_pkey" PRIMARY KEY ("company_id"),
    CONSTRAINT "CompanyDatabase_status_check" CHECK ("status" IN ('MIGRATING', 'ACTIVE')),
    CONSTRAINT "CompanyDatabase_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CompanyDatabase_database_name_key" ON "CompanyDatabase"("database_name");

CREATE TRIGGER nairim_audit_changes AFTER INSERT OR UPDATE OR DELETE ON "CompanyDatabase"
  FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log('CompanyDatabase');

-- Trava: depois que uma empresa tem banco próprio (ou enquanto ele é copiado),
-- este banco recusa escrita nos dados de negócio dela. É o que impede um
-- processo desatualizado, um script ou uma versão antiga do sistema de gravar
-- na cópia que ficou para trás e perder o dado.
--
-- Uma migration futura que altere DADOS de negócio precisa liberar a trava
-- dentro da própria migration, na primeira linha:
--   SET LOCAL nairim.company_database_maintenance = 'on';
CREATE FUNCTION nairim_guard_company_database() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  row_data jsonb;
  owner_company text;
BEGIN
  IF current_setting('nairim.company_database_maintenance', true) = 'on'
     OR NOT EXISTS (SELECT 1 FROM "CompanyDatabase") THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  row_data := to_jsonb(coalesce(NEW, OLD));
  owner_company := row_data->>'company_id';
  IF owner_company IS NULL AND TG_TABLE_NAME = 'Address' THEN
    SELECT found.company_id INTO owner_company FROM (
      SELECT p.company_id FROM "PropertyAddress" l JOIN "Property" p ON p.id = l.property_id WHERE l.address_id = row_data->>'id'
      UNION ALL
      SELECT o.company_id FROM "OwnerAddress" l JOIN "Owner" o ON o.id = l.owner_id WHERE l.address_id = row_data->>'id'
      UNION ALL
      SELECT t.company_id FROM "TenantAddress" l JOIN "Tenant" t ON t.id = l.tenant_id WHERE l.address_id = row_data->>'id'
      UNION ALL
      SELECT a.company_id FROM "AgencyAddress" l JOIN "Agency" a ON a.id = l.agency_id WHERE l.address_id = row_data->>'id'
      UNION ALL
      SELECT s.company_id FROM "SupplierAddress" l JOIN "Supplier" s ON s.id = l.supplier_id WHERE l.address_id = row_data->>'id'
    ) found LIMIT 1;
  ELSIF owner_company IS NULL THEN
    -- Tabelas filhas não têm company_id: a empresa vem do registro pai.
    owner_company := coalesce(
      (SELECT company_id FROM "Property" WHERE id = row_data->>'property_id'),
      (SELECT company_id FROM "Owner" WHERE id = row_data->>'owner_id'),
      (SELECT company_id FROM "Tenant" WHERE id = row_data->>'tenant_id'),
      (SELECT company_id FROM "Agency" WHERE id = row_data->>'agency_id'),
      (SELECT company_id FROM "Supplier" WHERE id = row_data->>'supplier_id'),
      (SELECT company_id FROM "Planning" WHERE id = row_data->>'planning_id'),
      (SELECT company_id FROM "Investment" WHERE id = row_data->>'investment_id'),
      (SELECT company_id FROM "AdjustmentIndex" WHERE id = row_data->>'adjustment_index_id'),
      (SELECT coalesce(o.company_id, t.company_id, a.company_id, s.company_id) FROM "Contact" c
         LEFT JOIN "Owner" o ON o.id = c.owner_id
         LEFT JOIN "Tenant" t ON t.id = c.tenant_id
         LEFT JOIN "Agency" a ON a.id = c.agency_id
         LEFT JOIN "Supplier" s ON s.id = c.supplier_id
         WHERE c.id = row_data->>'contact_id'));
  END IF;

  IF EXISTS (SELECT 1 FROM "CompanyDatabase" WHERE company_id = owner_company) THEN
    RAISE EXCEPTION 'NAIRIM_COMPANY_DATABASE: os dados desta empresa ficam no banco proprio dela'
      USING DETAIL = format('empresa %s, tabela %s', owner_company, TG_TABLE_NAME);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

-- Todas as tabelas de negócio. Ficam fora as de identidade, que continuam no
-- banco central para todas as empresas, e a fila de auditoria.
DO $$
DECLARE table_name text;
BEGIN
  FOR table_name IN
    SELECT relname FROM pg_class
    WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace
      AND relname NOT IN (
        '_prisma_migrations', 'CompanyDatabase', 'AuditLogOutbox',
        'Company', 'CompanyBranding', 'User', 'UserGroup', 'UserGroupPermission', 'UserAccessSchedule',
        'WhatsappConnection', 'PublicSiteSettings')
  LOOP
    EXECUTE format('CREATE TRIGGER nairim_company_database_guard BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION nairim_guard_company_database()', table_name);
  END LOOP;
END;
$$;
