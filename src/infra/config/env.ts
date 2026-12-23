/**
 * Acesso e validação das variáveis de ambiente server-side.
 *
 * Espelha api-nairim-v2/src/env.ts. No Next.js as variáveis de servidor são
 * lidas de `process.env` (disponíveis apenas no runtime Node — todos os Route
 * Handlers que usam este módulo devem declarar `export const runtime = 'nodejs'`).
 *
 * Import obrigatório apenas em código server-side. Nunca importe em Client
 * Components (exporia segredos como JWT_SECRET / DATABASE_URL).
 *
 * Origem: api-nairim-v2/src/env.ts
 */

/** Lê uma variável obrigatória; lança se ausente (falha rápida no boot). */
function required(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`❌ Variável de ambiente ${key} não definida`);
  }
  return value;
}

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? 'development',

  // Banco central: empresas, usuários e permissões. Os dados de negócio de cada
  // empresa ficam num banco próprio no mesmo servidor (src/infra/company-databases).
  DATABASE_URL: required('DATABASE_URL'),

  // Empresa nova ganha banco próprio. `false` volta a criar tudo no banco central
  // (as que já têm banco próprio continuam nele).
  COMPANY_DATABASES_ENABLED: process.env.COMPANY_DATABASES_ENABLED !== 'false',
  // Conexões simultâneas por banco de empresa, em cada processo do sistema.
  COMPANY_DATABASE_POOL_MAX: Number(process.env.COMPANY_DATABASE_POOL_MAX || 5),

  JWT_SECRET: required('JWT_SECRET'),

  // Expiração ABSOLUTA do token de sessão (após esse tempo exige novo login).
  // A expiração por inatividade é tratada no frontend (cookie de sessão).
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN ?? '8h',

  BASE_URL: process.env.BASE_URL ?? 'http://localhost:3000',

  // Cota padrão de banco de dados em MB, usada quando a Company não define
  // `db_quota_mb`. Espelha DEFAULT_DB_QUOTA_MB do backend (default 10).
  DEFAULT_DB_QUOTA_MB: Number(process.env.DEFAULT_DB_QUOTA_MB ?? 10),

  // MinIO (CDN self-hosted, S3 compatível) — usado no módulo de uploads.
  MINIO_ENDPOINT: process.env.MINIO_ENDPOINT ?? '',
  MINIO_PUBLIC_URL: process.env.MINIO_PUBLIC_URL ?? '',
  MINIO_ACCESS_KEY: process.env.MINIO_ACCESS_KEY ?? '',
  MINIO_SECRET_KEY: process.env.MINIO_SECRET_KEY ?? '',
  MINIO_BUCKET: process.env.MINIO_BUCKET ?? 'imagens',
  MINIO_REGION: process.env.MINIO_REGION ?? 'us-east-1',

  // Rate limiting de login.
  RATE_LIMIT_WINDOW_MS: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 5 * 60 * 1000),
  RATE_LIMIT_MAX_REQUESTS: Number(process.env.RATE_LIMIT_MAX_REQUESTS ?? 10000),

  // Assistente de IA (DeepSeek). Opcional: sem a configuração completa o chat
  // não aparece e o resto do sistema funciona normalmente. Só no servidor.
  AI_CHAT_ENABLED: process.env.AI_CHAT_ENABLED === 'true',
  DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY ?? '',
  AI_KEYS_ENCRYPTION_KEY: process.env.AI_KEYS_ENCRYPTION_KEY ?? '',
  DEEPSEEK_BASE_URL: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
  DEEPSEEK_MODEL: process.env.DEEPSEEK_MODEL || 'deepseek-flash',
  // Conexão com o role somente leitura (scripts/ai-readonly-role.sql).
  AI_DATABASE_URL: process.env.AI_DATABASE_URL ?? '',
  // Segredo do HMAC enviado à DeepSeek como `user_id` (isola o cache por empresa).
  AI_CACHE_KEY_SECRET: process.env.AI_CACHE_KEY_SECRET ?? '',

  // Agente no WhatsApp (Evolution API). Opcional e dependente do assistente de IA.
  WHATSAPP_AGENT_ENABLED: process.env.WHATSAPP_AGENT_ENABLED === 'true',
  EVOLUTION_API_URL: (process.env.EVOLUTION_API_URL ?? '').replace(/\/+$/, ''),
  EVOLUTION_API_KEY: process.env.EVOLUTION_API_KEY ?? '',
  // Endereço em que a Evolution alcança este servidor (pode ser o da rede interna do Docker).
  WHATSAPP_WEBHOOK_BASE_URL: (process.env.WHATSAPP_WEBHOOK_BASE_URL ?? '').replace(/\/+$/, ''),
} as const;

let warnedAboutAiConfig = false;

/** A credencial pode vir do ambiente ou do cadastro da empresa. */
export function isAiChatConfigured(): boolean {
  if (!env.AI_CHAT_ENABLED) return false;
  const missing = (['AI_DATABASE_URL', 'AI_CACHE_KEY_SECRET'] as const).filter((key) => !env[key]);
  if (missing.length && !warnedAboutAiConfig) {
    warnedAboutAiConfig = true;
    console.warn(`[ai-chat] desligado: faltam as variáveis ${missing.join(', ')}.`);
  }
  return missing.length === 0;
}

let warnedAboutWhatsappConfig = false;

/** O agente do WhatsApp usa o assistente de IA: sem ele, também fica desligado. */
export function isWhatsappAgentConfigured(): boolean {
  if (!env.WHATSAPP_AGENT_ENABLED || !isAiChatConfigured()) return false;
  const missing = (['EVOLUTION_API_URL', 'EVOLUTION_API_KEY', 'WHATSAPP_WEBHOOK_BASE_URL'] as const).filter((key) => !env[key]);
  if (missing.length && !warnedAboutWhatsappConfig) {
    warnedAboutWhatsappConfig = true;
    console.warn(`[whatsapp] desligado: faltam as variáveis ${missing.join(', ')}.`);
  }
  return missing.length === 0;
}
