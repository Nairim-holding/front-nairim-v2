/**
 * Limites de uso: rajada e resposta simultânea (em memória — o app roda em uma
 * instância) e cotas diária por usuário e mensal por empresa (no banco).
 *
 * Camada: infra.
 */
import type { ChatError } from '@/core/ai/types';
import type { AiUsageSnapshot } from '@/infra/repositories/prisma-ai-chat-repository';

export const MAX_MESSAGES_PER_MINUTE = 6;
const WINDOW_MS = 60_000;
/** São Paulo está em UTC-3 o ano todo desde 2019. */
const SAO_PAULO_OFFSET_MS = 3 * 3_600_000;

interface UserActivity { busy: boolean; recent: number[] }

const globalForGuard = globalThis as unknown as { aiChatActivity?: Map<string, UserActivity> };
const activity = globalForGuard.aiChatActivity ??= new Map<string, UserActivity>();

/** Reserva a vez do usuário; chame `release` ao terminar a resposta. */
export function acquireChatSlot(userKey: string, now = Date.now()): { release(): void } | { error: ChatError } {
  const user = activity.get(userKey) ?? { busy: false, recent: [] };
  activity.set(userKey, user);
  user.recent = user.recent.filter((time) => now - time < WINDOW_MS);

  if (user.busy) {
    return { error: { code: 'BUSY', message: 'Aguarde a resposta anterior terminar.', retryable: true } };
  }
  if (user.recent.length >= MAX_MESSAGES_PER_MINUTE) {
    return {
      error: {
        code: 'RATE_LIMITED',
        message: 'Muitas perguntas em pouco tempo. Aguarde um instante.',
        retryable: true,
        resetAt: new Date(user.recent[0] + WINDOW_MS).toISOString(),
      },
    };
  }
  user.busy = true;
  user.recent.push(now);
  return { release: () => { user.busy = false; } };
}

export function resetChatSlots(): void {
  activity.clear();
}

export interface UsageLimits {
  daily_messages_per_user: number;
  daily_tokens_per_user: number;
  monthly_cost_cap_micros: number;
}

/** `today` é a meia-noite UTC do dia atual em São Paulo. */
export function checkQuota(limits: UsageLimits, usage: AiUsageSnapshot, today: Date): ChatError | null {
  if (usage.companyCostThisMonthMicros >= limits.monthly_cost_cap_micros) {
    const nextMonth = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1);
    return {
      code: 'QUOTA_EXCEEDED',
      message: 'O limite mensal de uso do assistente pela empresa foi atingido.',
      retryable: false,
      resetAt: new Date(nextMonth + SAO_PAULO_OFFSET_MS).toISOString(),
    };
  }
  const messagesOver = usage.userMessagesToday >= limits.daily_messages_per_user;
  if (messagesOver || usage.userTokensToday >= limits.daily_tokens_per_user) {
    return {
      code: 'QUOTA_EXCEEDED',
      message: messagesOver
        ? `Você atingiu o limite de ${limits.daily_messages_per_user} perguntas por hoje.`
        : 'Você atingiu o limite de uso do assistente por hoje.',
      retryable: false,
      resetAt: new Date(today.getTime() + 86_400_000 + SAO_PAULO_OFFSET_MS).toISOString(),
    };
  }
  return null;
}
