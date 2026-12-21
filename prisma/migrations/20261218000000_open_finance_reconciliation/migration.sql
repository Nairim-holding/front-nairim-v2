ALTER TABLE "Transaction" ADD COLUMN "open_finance_movement_id" UUID;
CREATE UNIQUE INDEX "Transaction_company_id_open_finance_movement_id_key"
    ON "Transaction" ("company_id", "open_finance_movement_id");
