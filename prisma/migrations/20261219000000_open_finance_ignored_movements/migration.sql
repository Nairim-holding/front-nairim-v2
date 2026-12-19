-- Movimentos do extrato Open Finance marcados como "Ignorar" (doc 58, 19/12/2026).
CREATE TABLE "OpenFinanceIgnoredMovement" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "movement_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpenFinanceIgnoredMovement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OpenFinanceIgnoredMovement_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OpenFinanceIgnoredMovement_company_id_movement_id_key"
    ON "OpenFinanceIgnoredMovement"("company_id", "movement_id");

CREATE TRIGGER nairim_audit_changes AFTER INSERT OR UPDATE OR DELETE ON "OpenFinanceIgnoredMovement"
  FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log('OpenFinanceIgnoredMovement');
