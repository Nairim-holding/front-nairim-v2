-- Modelos de outros provedores compatíveis com a API da OpenAI.
-- Perfis existentes continuam na DeepSeek (valor padrão).
ALTER TABLE "AiModelProfile"
    ADD COLUMN "provider" VARCHAR(20) NOT NULL DEFAULT 'deepseek',
    ADD COLUMN "base_url" VARCHAR(200),
    ADD COLUMN "input_price_micros" INTEGER,
    ADD COLUMN "output_price_micros" INTEGER;
