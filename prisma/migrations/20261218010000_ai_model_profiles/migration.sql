-- nairim_audit_snapshot descarta campos api_key, inclusive a cifra.
CREATE TABLE "AiModelProfile" (
    "id" TEXT PRIMARY KEY,
    "company_id" TEXT NOT NULL REFERENCES "Company"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
    "label" VARCHAR(60) NOT NULL,
    "model" VARCHAR(80) NOT NULL,
    "encrypted_api_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE ("company_id", "label"),
    UNIQUE ("company_id", "id")
);

CREATE TABLE "AiModelPreference" (
    "id" TEXT PRIMARY KEY,
    "company_id" TEXT NOT NULL REFERENCES "Company"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
    "user_id" TEXT NOT NULL REFERENCES "User"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
    "profile_id" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    UNIQUE ("company_id", "user_id"),
    FOREIGN KEY ("company_id", "profile_id") REFERENCES "AiModelProfile"("company_id", "id")
        ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AiModelPreference_company_id_profile_id_idx" ON "AiModelPreference" ("company_id", "profile_id");

CREATE TRIGGER nairim_audit_changes AFTER INSERT OR UPDATE OR DELETE ON "AiModelProfile"
    FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log('AiModelProfile');
CREATE TRIGGER nairim_audit_changes AFTER INSERT OR UPDATE OR DELETE ON "AiModelPreference"
    FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log('AiModelPreference');
