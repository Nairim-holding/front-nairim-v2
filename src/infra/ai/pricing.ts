/**
 * Preços da DeepSeek em US$ por 1 milhão de tokens — ESTIMATIVA para controle
 * interno; a cobrança real está no painel do provedor. Conferidos em
 * https://api-docs.deepseek.com/quick_start/pricing na data abaixo.
 *
 * Pico: 01h–04h e 06h–10h UTC, de segunda a sexta (fora feriados chineses, que
 * não são considerados aqui — a estimativa fica um pouco acima nesses dias).
 *
 * Camada: infra.
 */
import type { LlmUsage } from '@/core/ai/llm-client';
import type { ModelPrice } from '@/core/ai/model-profiles';
import type { AiProviderId } from '@/core/ai/providers';

export const PRICES_CHECKED_AT = '2026-12-18';

interface Price { hit: number; miss: number; output: number }

const PEAK_PRICES: Record<'flash' | 'pro', Price> = {
  flash: { hit: 0.006, miss: 0.3, output: 1.2 },
  pro: { hit: 0.044, miss: 1.32, output: 3.96 },
};

export function isPeakHour(at: Date): boolean {
  const day = at.getUTCDay();
  const hour = at.getUTCHours();
  return day >= 1 && day <= 5 && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10));
}

/** Cenários separados para o saldo em USD na faixa de preço atual. */
export function estimateTokenCapacity(usd: number, model: string, at: Date) {
  if (!['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-pro'].includes(model)) return null;
  const price = PEAK_PRICES[model.includes('pro') ? 'pro' : 'flash'];
  const budget = Math.max(0, usd) * 1_000_000 / (isPeakHour(at) ? 1 : 0.5);
  return { input: Math.floor(budget / price.miss), output: Math.floor(budget / price.output) };
}

/**
 * Custo de um modelo cadastrado. O preço informado no cadastro vale para
 * qualquer provedor (tokens em cache contam como entrada, para não subestimar);
 * sem ele, só a DeepSeek tem tabela e os demais ficam fora do gasto e do limite.
 */
export function profileCost(profile: { provider: AiProviderId; price: ModelPrice | null }) {
  return (usage: LlmUsage, model: string, at: Date): number => {
    const { price } = profile;
    if (price) {
      return Math.ceil(((usage.cacheHitTokens + usage.cacheMissTokens) * price.input + usage.outputTokens * price.output) / 1_000_000);
    }
    return profile.provider === 'deepseek' ? costMicros(usage, model, at) : 0;
  };
}

/** Custo em milionésimos de dólar (tokens × US$ por milhão). */
export function costMicros(usage: LlmUsage, model: string, at: Date): number {
  const price = PEAK_PRICES[model.includes('pro') ? 'pro' : 'flash'];
  const factor = isPeakHour(at) ? 1 : 0.5;
  return Math.ceil(
    (usage.cacheHitTokens * price.hit + usage.cacheMissTokens * price.miss + usage.outputTokens * price.output) * factor,
  );
}
