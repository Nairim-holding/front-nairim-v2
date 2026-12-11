/**
 * Porta do provedor de LLM. O orquestrador do chat só conhece esta interface;
 * trocar de provedor é escrever outro adaptador em `infra/ai/`.
 *
 * Camada: core.
 */

export interface LlmToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type LlmMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: LlmToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface LlmToolDefinition {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface LlmUsage {
  cacheHitTokens: number;
  cacheMissTokens: number;
  outputTokens: number;
}

export interface LlmRequest {
  messages: LlmMessage[];
  tools: LlmToolDefinition[];
  /** `none` obriga o modelo a responder em texto (última rodada). */
  toolChoice: 'auto' | 'none';
  /** Chave opaca de isolamento do cache no provedor (HMAC da empresa). */
  userKey: string;
  maxTokens: number;
  signal?: AbortSignal;
}

export type LlmStreamEvent =
  | { type: 'content'; text: string }
  | {
      type: 'done';
      finishReason: string;
      content: string;
      toolCalls: LlmToolCall[];
      usage: LlmUsage | null;
      model: string;
    };

export interface LlmClient {
  stream(request: LlmRequest): AsyncGenerator<LlmStreamEvent>;
}

export type LlmErrorCode =
  | 'AUTH'
  | 'BALANCE'
  | 'RATE_LIMIT'
  | 'UNAVAILABLE'
  | 'TIMEOUT'
  | 'BAD_REQUEST'
  | 'ABORTED';

export class LlmError extends Error {
  constructor(
    readonly code: LlmErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}
