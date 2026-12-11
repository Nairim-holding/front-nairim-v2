/**
 * Client Prisma usado SOMENTE pelas ferramentas do assistente de IA.
 *
 * Conecta com o role somente leitura de `scripts/ai-readonly-role.sql`, com
 * poucas conexões (não disputa com o app) e timeout curto. A sessão também é
 * forçada a read-only, como segunda barreira caso a URL aponte para outro
 * usuário por engano. Mantém a mesma extensão de tenant do client principal.
 *
 * Camada: infra.
 */
import 'server-only';
import { env } from '@/infra/config/env';
import { createTenantPrismaClient, type ExtendedPrisma } from '@/infra/database/prisma';

const globalForAi = globalThis as unknown as { aiReadonlyPrisma?: ExtendedPrisma };

export function getAiReadonlyPrisma(): ExtendedPrisma {
  if (!env.AI_DATABASE_URL) throw new Error('AI_DATABASE_URL não definida.');
  // Singleton global: mesma proteção contra hot reload do client principal.
  globalForAi.aiReadonlyPrisma ??= createTenantPrismaClient({
    connectionString: env.AI_DATABASE_URL,
    max: 3,
    connectionTimeoutMillis: 5000,
    statement_timeout: 3000,
    options: '-c default_transaction_read_only=on',
  });
  return globalForAi.aiReadonlyPrisma;
}
