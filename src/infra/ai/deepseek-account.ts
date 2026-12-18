import 'server-only';
import { z } from 'zod';
import { ValidationError } from '@/core/errors/domain-errors';
import { env } from '@/infra/config/env';
import { estimateTokenCapacity } from '@/infra/ai/pricing';

const models = z.object({ data: z.array(z.object({ id: z.string() })) });
const money = z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number).pipe(z.number().finite());
const balance = z.object({
  is_available: z.boolean(),
  balance_infos: z.array(z.object({
    currency: z.enum(['USD', 'CNY']), total_balance: money, granted_balance: money, topped_up_balance: money,
  })),
});

async function get(path: '/models' | '/user/balance', apiKey: string): Promise<unknown> {
  try {
    const response = await fetch(env.DEEPSEEK_BASE_URL.replace(/\/+$/, '') + path, {
      headers: { Authorization: 'Bearer ' + apiKey },
      signal: AbortSignal.timeout(8000), cache: 'no-store', redirect: 'error',
    });
    if (response.status === 401 || response.status === 403) {
      throw new ValidationError('A DeepSeek recusou a chave. Confira a credencial e as permissões.');
    }
    if (!response.ok) throw new Error();
    return await response.json();
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError('Não foi possível consultar a DeepSeek. Tente novamente mais tarde.');
  }
}

export async function verifyDeepSeekModel(apiKey: string, model: string) {
  const result = models.safeParse(await get('/models', apiKey));
  if (!result.success || !result.data.data.some(item => item.id === model)) {
    throw new ValidationError('A DeepSeek não confirmou a disponibilidade deste modelo para a chave.');
  }
}

export async function readDeepSeekBalance(apiKey: string, model: string) {
  const result = balance.safeParse(await get('/user/balance', apiKey));
  if (!result.success) throw new ValidationError('A DeepSeek não retornou um saldo válido.');
  const now = new Date();
  return {
    available: result.data.is_available, checkedAt: now.toISOString(),
    balances: result.data.balance_infos.map(item => ({
      currency: item.currency, total: item.total_balance, granted: item.granted_balance, paid: item.topped_up_balance,
      capacity: item.currency === 'USD' ? estimateTokenCapacity(item.total_balance, model, now) : null,
    })),
  };
}
