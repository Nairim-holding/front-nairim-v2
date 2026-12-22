/**
 * Composition root do assistente de IA: monta as dependências de uma pergunta a
 * partir da SESSÃO. Empresa e usuário ficam amarrados aqui — nada do que o
 * navegador ou o modelo enviem altera o escopo.
 *
 * Camada: infra.
 */
import 'server-only';
import { createHmac } from 'node:crypto';
import type { ResolvedProfile } from '@/core/ai/model-profiles';
import type { ChatError } from '@/core/ai/types';
import { AI_PROVIDERS } from '@/core/ai/providers';
import type { SendChatMessageDeps } from '@/core/ai/use-cases/send-chat-message';
import type { DecodedSessionToken } from '@/core/cryptography/token-signer';
import { getAiReadonlyPrisma } from '@/infra/ai/ai-readonly-prisma';
import { ChatCompletionsClient } from '@/infra/ai/chat-completions-client';
import { DeepSeekSearchClient } from '@/infra/ai/deepseek-search-client';
import { loadNameDirectory } from '@/infra/ai/name-directory';
import { profileCost } from '@/infra/ai/pricing';
import { createToolRunner, type ViewAccess } from '@/infra/ai/tool-registry';
import { acquireChatSlot, checkQuota } from '@/infra/ai/usage-guard';
import { resolveViewAccess } from '@/infra/auth/session';
import { env } from '@/infra/config/env';
import { runWithTenant } from '@/infra/database/tenant-context';
import { aiModels } from '@/infra/factories/ai-model-factory';
import { findAiSettings, PrismaAiChatStore, readAiUsage } from '@/infra/repositories/prisma-ai-chat-repository';
import { isAiEnabled } from '@/shared/data/ai-chat-terms';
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

export function buildAiChatDeps(
  session: DecodedSessionToken, access: ViewAccess, profile: ResolvedProfile,
): SendChatMessageDeps {
  const companyId = session.company_id;
  const today = () => occupancyDate();
  return {
    llm: new ChatCompletionsClient(profile),
    store: new PrismaAiChatStore(companyId, session.id, today),
    tools: createToolRunner({
      companyId,
      db: getAiReadonlyPrisma(),
      today,
      access,
      // Só a DeepSeek tem busca na internet; nos outros provedores a ferramenta some.
      web: AI_PROVIDERS[profile.provider].webSearch
        ? new DeepSeekSearchClient({ apiKey: profile.apiKey, baseUrl: profile.baseUrl }) : undefined,
      loadAccess: () => runWithTenant(companyId, () => resolveViewAccess(session)),
      onError: (tool, error) => logFailure(companyId, tool, error),
    }),
    names: { list: () => runWithTenant(companyId, () => loadNameDirectory(getAiReadonlyPrisma(), companyId, access)) },
    today,
    now: () => Date.now(),
    costMicros: profileCost(profile),
    onError: (error) => logFailure(companyId, 'chat', error),
  };
}

export type ChatTurn =
  | { deps: SendChatMessageDeps; release(): void }
  | { status: number; error: ChatError };

/**
 * Tudo o que precisa valer antes de uma pergunta, na tela ou no WhatsApp:
 * permissão, opt-in da empresa, uma resposta por vez e cotas. Chamar dentro do
 * contexto de tenant; quem recebe `deps` chama `release` ao terminar.
 */
export async function openChatTurn(session: DecodedSessionToken): Promise<ChatTurn> {
  const access = await resolveViewAccess(session);
  if (!access('ai-assistant')) {
    return { status: 403, error: { code: 'FORBIDDEN', message: 'Seu grupo de usuário não tem acesso ao assistente.', retryable: false } };
  }
  const settings = await findAiSettings(session.company_id);
  if (!isAiEnabled(settings)) {
    return { status: 403, error: { code: 'NOT_ENABLED', message: 'O assistente não está habilitado para esta empresa.', retryable: false } };
  }
  const slot = acquireChatSlot(`${session.company_id}:${session.id}`);
  if ('error' in slot) return { status: slot.error.code === 'BUSY' ? 409 : 429, error: slot.error };
  try {
    const today = occupancyDate();
    const quota = checkQuota(settings, await readAiUsage(session.company_id, session.id, today), today);
    if (quota) {
      slot.release();
      return { status: 429, error: quota };
    }
    const profile = await aiModels.resolve(session.company_id, session.id);
    return { deps: buildAiChatDeps(session, access, profile), release: slot.release };
  } catch (error) {
    slot.release();
    throw error;
  }
}
