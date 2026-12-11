-- Assistente de Dados com IA (11/12/2026). Migration ADITIVA: só enums e
-- tabelas novas. O deploy não roda migrations: aplique em cada ambiente com
-- `prisma migrate deploy` ANTES de ligar AI_CHAT_ENABLED.
-- Depois, crie o usuário somente leitura com scripts/ai-readonly-role.sql.

-- CreateEnum
CREATE TYPE "AiMessageRole" AS ENUM ('SYSTEM', 'USER', 'ASSISTANT', 'TOOL');

-- CreateEnum
CREATE TYPE "AiAnswerKind" AS ENUM ('ANSWER', 'NOT_FOUND', 'FORBIDDEN', 'REFUSAL', 'ERROR', 'ABORTED');

-- CreateEnum
CREATE TYPE "AiGrounding" AS ENUM ('VERIFIED', 'UNVERIFIED', 'NOT_APPLICABLE');

-- CreateTable
CREATE TABLE "AiSettings" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "terms_version" VARCHAR(20),
    "terms_accepted_at" TIMESTAMP(3),
    "terms_accepted_by" TEXT,
    "daily_messages_per_user" INTEGER NOT NULL DEFAULT 40,
    "daily_tokens_per_user" INTEGER NOT NULL DEFAULT 150000,
    "monthly_cost_cap_micros" INTEGER NOT NULL DEFAULT 5000000,
    "retention_days" INTEGER NOT NULL DEFAULT 90,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiConversation" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "prompt_version" VARCHAR(20) NOT NULL,
    "history_start_seq" INTEGER NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiMessage" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "role" "AiMessageRole" NOT NULL,
    "llm_payload" JSONB NOT NULL,
    "display_text" TEXT,
    "display_blocks" JSONB,
    "sources" JSONB,
    "client_message_id" VARCHAR(64),
    "tool_name" VARCHAR(60),
    "tool_row_count" INTEGER,
    "answer_kind" "AiAnswerKind",
    "grounding" "AiGrounding",
    "grounding_issues" JSONB,
    "model" VARCHAR(60),
    "cache_hit_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_miss_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "error_code" VARCHAR(40),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiEntityRef" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "ref" VARCHAR(16) NOT NULL,
    "entity_type" VARCHAR(20) NOT NULL,
    "entity_id" TEXT NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiEntityRef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsageDaily" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "llm_calls" INTEGER NOT NULL DEFAULT 0,
    "tool_calls" INTEGER NOT NULL DEFAULT 0,
    "cache_hit_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_miss_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AiUsageDaily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AiSettings_company_id_key" ON "AiSettings"("company_id");

-- CreateIndex
CREATE INDEX "AiConversation_company_id_user_id_last_message_at_idx" ON "AiConversation"("company_id", "user_id", "last_message_at");

-- CreateIndex
CREATE INDEX "AiMessage_company_id_created_at_idx" ON "AiMessage"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "AiMessage_conversation_id_seq_key" ON "AiMessage"("conversation_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "AiMessage_conversation_id_client_message_id_key" ON "AiMessage"("conversation_id", "client_message_id");

-- CreateIndex
CREATE INDEX "AiEntityRef_company_id_idx" ON "AiEntityRef"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "AiEntityRef_conversation_id_ref_key" ON "AiEntityRef"("conversation_id", "ref");

-- CreateIndex
CREATE UNIQUE INDEX "AiEntityRef_conversation_id_entity_type_entity_id_key" ON "AiEntityRef"("conversation_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "AiUsageDaily_company_id_day_idx" ON "AiUsageDaily"("company_id", "day");

-- CreateIndex
CREATE UNIQUE INDEX "AiUsageDaily_company_id_user_id_day_key" ON "AiUsageDaily"("company_id", "user_id", "day");

-- AddForeignKey
ALTER TABLE "AiSettings" ADD CONSTRAINT "AiSettings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiConversation" ADD CONSTRAINT "AiConversation_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiConversation" ADD CONSTRAINT "AiConversation_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "AiConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiEntityRef" ADD CONSTRAINT "AiEntityRef_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "AiConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageDaily" ADD CONSTRAINT "AiUsageDaily_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Só a configuração (opt-in e aceite de termos) entra na auditoria. Conversas
-- ficam de fora de propósito: o conteúdo não pode ir para os logs.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid = to_regclass('"AiSettings"')
      AND NOT t.tgisinternal AND p.proname = 'nairim_write_audit_log'
  ) THEN
    CREATE TRIGGER nairim_audit_changes AFTER INSERT OR UPDATE OR DELETE ON "AiSettings"
      FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log('AiSettings');
  END IF;
END $$;
