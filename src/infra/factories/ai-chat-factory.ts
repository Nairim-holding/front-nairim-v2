/**
 * Composition root do assistente de IA: monta as dependências de uma pergunta a
 * partir da SESSÃO. Empresa e usuário ficam amarrados aqui — nada do que o
 * navegador ou o modelo enviem altera o escopo.
 *
 * Camada: infra.
 */
import 'server-only';
import { createHmac } from 'node:crypto';
import type { SendChatMessageDeps } from '@/core/ai/use-cases/send-chat-message';
import type { DecodedSessionToken } from '@/core/cryptography/token-signer';
import { getAiReadonlyPrisma } from '@/infra/ai/ai-readonly-prisma';
import { DeepSeekClient } from '@/infra/ai/deepseek-client';
import { DeepSeekSearchClient } from '@/infra/ai/deepseek-search-client';
import { loadNameDirectory } from '@/infra/ai/name-directory';
import { costMicros } from '@/infra/ai/pricing';
import { createToolRunner, type ViewAccess } from '@/infra/ai/tool-registry';
import { resolveViewAccess } from '@/infra/auth/session';
import { env } from '@/infra/config/env';
import { runWithTenant } from '@/infra/database/tenant-context';
import { PrismaAiChatStore } from '@/infra/repositories/prisma-ai-chat-repository';
import { occupancyDate } from '@/shared/utils/property-occupancy';

/** Identificador enviado ao provedor: isola o cache por empresa sem revelar qual é. */
export function aiTenantKey(companyId: string): string {
  return createHmac('sha256', env.AI_CACHE_KEY_SECRET).update(companyId).digest('hex');
}

/** Só metadados no log: nunca pergunta, resposta, argumentos ou dados. */
function logFailure(companyId: string, step: string, error: unknown): void {
  const detail = error as { name?: string; code?: string; status?: number };
  console.error('[ai-chat] falha', { step, company: companyId, error: detail?.name, code: detail?.code, status: detail?.status });
}

export function buildAiChatDeps(session: DecodedSessionToken, access: ViewAccess): SendChatMessageDeps {
  const companyId = session.company_id;
  const today = () => occupancyDate();
  return {
    llm: new DeepSeekClient({ apiKey: env.DEEPSEEK_API_KEY, baseUrl: env.DEEPSEEK_BASE_URL, model: env.DEEPSEEK_MODEL }),
    store: new PrismaAiChatStore(companyId, session.id, today),
    tools: createToolRunner({
      companyId,
      db: getAiReadonlyPrisma(),
      today,
      access,
      web: new DeepSeekSearchClient({ apiKey: env.DEEPSEEK_API_KEY, baseUrl: env.DEEPSEEK_BASE_URL }),
      loadAccess: () => runWithTenant(companyId, () => resolveViewAccess(session)),
      onError: (tool, error) => logFailure(companyId, tool, error),
    }),
    names: { list: () => runWithTenant(companyId, () => loadNameDirectory(getAiReadonlyPrisma(), companyId, access)) },
    today,
    now: () => Date.now(),
    costMicros,
    onError: (error) => logFailure(companyId, 'chat', error),
  };
}
