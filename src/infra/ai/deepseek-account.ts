import 'server-only';
import { z } from 'zod';
import { ValidationError } from '@/core/errors/domain-errors';
import { estimateTokenCapacity } from '@/infra/ai/pricing';

const money = z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number).pipe(z.number().finite());
const balance = z.object({
  is_available: z.boolean(),
  balance_infos: z.array(z.object({
    currency: z.enum(['USD', 'CNY']), total_balance: money, granted_balance: money, topped_up_balance: money,
  })),
});

async function get(path: '/user/balance', apiKey: string, baseUrl: string): Promise<unknown> {
  try {
    const response = await fetch(baseUrl.replace(/\/+$/, '') + path, {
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

/** Saldo da conta DeepSeek (só esse provedor tem a consulta). */
export async function readDeepSeekBalance(apiKey: string, model: string, baseUrl: string) {
  const result = balance.safeParse(await get('/user/balance', apiKey, baseUrl));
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
