import 'server-only';
import { z } from 'zod';
import type { Advisor } from '@/core/use-cases/open-finance/suggestions';
import { ChatCompletionsClient } from '@/infra/ai/chat-completions-client';
import { profileCost } from '@/infra/ai/pricing';
import { acquireChatSlot, checkQuota } from '@/infra/ai/usage-guard';
import { isAiChatConfigured } from '@/infra/config/env';
import { aiTenantKey } from '@/infra/factories/ai-chat-factory';
import { aiModels } from '@/infra/factories/ai-model-factory';
import { findAiSettings, PrismaAiChatStore, readAiUsage } from '@/infra/repositories/prisma-ai-chat-repository';
import { AI_TERMS_VERSION } from '@/shared/data/ai-chat-terms';
import { occupancyDate } from '@/shared/utils/property-occupancy';

const index = z.number().int().nonnegative().nullable();
const decision = z.object({ candidato: index, categoria: index }).strict();
const prompt = `Ajude a conciliar um movimento bancário. Responda APENAS com JSON {"candidato":null,"categoria":null}.
Substitua cada null pelo índice (a partir de 0) na respectiva lista se houver evidência suficiente.
Candidatos já têm mesma conta, natureza e valor. Dias é a diferença de data, similaridade textual vai de 0 a 100.
Prefira descrições compatíveis e data próxima. Em caso de empate ou dúvida mantenha null.
Categoria é uma sugestão para um novo lançamento, que a pessoa confere antes de salvar. Considere os sinais financeiros
e quantos lançamentos semelhantes há no histórico. Se um sinal do movimento (ex.: tarifa, iof, juros, aluguel, imposto)
aparece nos sinais de uma única categoria, escolha-a. Não deduza categoria só pelo meio de pagamento (pix, ted, boleto).
Use null se faltarem evidências.`;

export function openFinanceAdvisor(companyId: string, userId: string, permitted: boolean): Advisor {
  return async signals => {
    if (!permitted || !isAiChatConfigured() || (!signals.candidatos.length && !signals.categorias.length)) return null;
    try {
      const settings = await findAiSettings(companyId);
      if (!settings?.enabled || settings.terms_version !== AI_TERMS_VERSION) return null;

      const slot = acquireChatSlot(companyId + ':' + userId);
      if ('error' in slot) return null;
      try {
        const today = occupancyDate();
        if (checkQuota(settings, await readAiUsage(companyId, userId, today), today)) return null;
        const profile = await aiModels.resolve(companyId, userId);
        const client = new ChatCompletionsClient({ ...profile, firstTokenTimeoutMs: 5000, totalTimeoutMs: 8000 });
        const stream = client.stream({
          messages: [{ role: 'system', content: prompt }, { role: 'user', content: JSON.stringify(signals) }],
          tools: [], toolChoice: 'none', maxTokens: 80, userKey: aiTenantKey(companyId),
        });
        for await (const event of stream) {
          if (event.type !== 'done') continue;
          const usage = event.usage ?? { cacheHitTokens: 0, cacheMissTokens: 0, outputTokens: 0 };
          await new PrismaAiChatStore(companyId, userId, () => today).recordUsage({
            messages: 1, llmCalls: 1, toolCalls: 0, usage, costMicros: profileCost(profile)(usage, event.model, new Date()),
          });
          if (event.finishReason !== 'stop') return null;
          const answer = decision.parse(JSON.parse(event.content));
          if (answer.candidato !== null && !signals.candidatos[answer.candidato]) return null;
          if (answer.categoria !== null && !signals.categorias[answer.categoria]) return null;
          return answer;
        }
      } finally {
        slot.release();
      }
    } catch {
      // A indisponibilidade do provedor não bloqueia a conferência local.
      return null;
    }
    return null;
  };
}
