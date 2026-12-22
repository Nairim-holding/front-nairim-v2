-- Agente no WhatsApp: cada usuário conecta o próprio número (instância da Evolution API)
-- e pergunta na conversa com ele mesmo.
-- CreateTable
CREATE TABLE "WhatsappConnection" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "instance_name" VARCHAR(60) NOT NULL,
    "connected" BOOLEAN NOT NULL DEFAULT false,
    "phone" VARCHAR(20),
    "conversation_id" TEXT,
    "terms_accepted_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsappConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappConnection_instance_name_key" ON "WhatsappConnection"("instance_name");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappConnection_company_id_user_id_key" ON "WhatsappConnection"("company_id", "user_id");

-- AddForeignKey
ALTER TABLE "WhatsappConnection" ADD CONSTRAINT "WhatsappConnection_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsappConnection" ADD CONSTRAINT "WhatsappConnection_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER nairim_audit_changes AFTER INSERT OR UPDATE OR DELETE ON "WhatsappConnection"
    FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log('WhatsappConnection');
