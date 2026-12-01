CREATE TABLE "OpenFinanceConnection" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "item_id" TEXT,
    "account_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpenFinanceConnection_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OpenFinanceConnection_profile_check" CHECK ("profile" IN ('PF', 'PJ')),
    CONSTRAINT "OpenFinanceConnection_account_check" CHECK ("account_id" IS NULL OR "item_id" IS NOT NULL),
    CONSTRAINT "OpenFinanceConnection_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OpenFinanceConnection_company_id_key" ON "OpenFinanceConnection"("company_id");
CREATE UNIQUE INDEX "OpenFinanceConnection_item_id_key" ON "OpenFinanceConnection"("item_id");

CREATE TRIGGER nairim_audit_changes AFTER INSERT OR UPDATE OR DELETE ON "OpenFinanceConnection"
  FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log('OpenFinanceConnection');
