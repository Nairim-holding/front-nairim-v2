/**
 * Validação de um modelo no cadastro: uma chamada mínima, com uma ferramenta,
 * no mesmo formato do chat. Prova de uma vez que a chave vale, que o modelo
 * existe para ela e que ele aceita chamadas de função (o assistente depende
 * disso). Custa poucos tokens. Nunca registra a chave nem a resposta.
 *
 * Camada: infra.
 */
import 'server-only';
import { LlmError } from '@/core/ai/llm-client';
import type { ResolvedProfile } from '@/core/ai/model-profiles';
import { providerName } from '@/core/ai/providers';
import { ValidationError } from '@/core/errors/domain-errors';
import { ChatCompletionsClient } from '@/infra/ai/chat-completions-client';

const PROBE_TOOL = {
  type: 'function' as const,
  function: { name: 'confirmar', description: 'Confirma o recebimento.', parameters: { type: 'object', properties: {} } },
};

export async function verifyModel(profile: ResolvedProfile): Promise<void> {
  const name = providerName(profile.provider);
  const client = new ChatCompletionsClient({ ...profile, firstTokenTimeoutMs: 15_000, totalTimeoutMs: 20_000, retryDelayMs: 500 });
  try {
    for await (const event of client.stream({
      messages: [{ role: 'user', content: 'Responda apenas: ok' }],
      tools: [PROBE_TOOL], toolChoice: 'auto', maxTokens: 64, userKey: 'model-check',
    })) {
      if (event.type === 'done') return;
    }
  } catch (error) {
    const code = error instanceof LlmError ? error.code : 'UNAVAILABLE';
    throw new ValidationError(
      code === 'AUTH' ? `${name} recusou a chave. Confira a credencial e as permissões.`
        : code === 'BALANCE' ? `A conta ${name} está sem saldo ou créditos.`
          : code === 'BAD_REQUEST' ? `${name} não aceitou o modelo "${profile.model}" com chamadas de função. Confira o nome do modelo; o assistente precisa desse recurso.`
            : code === 'RATE_LIMIT' ? `${name} limitou as chamadas desta chave. Tente novamente em instantes.`
              : `Não foi possível falar com ${name}. Confira a URL e tente novamente.`,
    );
  }
  throw new ValidationError(`${name} não confirmou a resposta do modelo.`);
}
