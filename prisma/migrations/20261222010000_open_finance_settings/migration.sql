-- Modo do Open Finance escolhido por empresa em Configurações: 'bank' (pago) ou 'meu-pluggy' (grátis).
-- Sem linha = 'bank', o comportamento anterior.
CREATE TABLE "OpenFinanceSettings" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "source" VARCHAR(20) NOT NULL DEFAULT 'bank',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpenFinanceSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OpenFinanceSettings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OpenFinanceSettings_company_id_key" ON "OpenFinanceSettings"("company_id");

CREATE TRIGGER nairim_audit_changes AFTER INSERT OR UPDATE OR DELETE ON "OpenFinanceSettings"
  FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log('OpenFinanceSettings');
