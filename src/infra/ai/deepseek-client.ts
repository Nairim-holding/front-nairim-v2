/**
 * Adaptador da API da DeepSeek (formato OpenAI) para a porta {@link LlmClient}.
 *
 * `fetch` direto, sem SDK: controlamos timeout, cancelamento e retentativa (um
 * retry automático depois de tokens já enviados cobraria duas vezes). Nunca
 * registra cabeçalhos nem o corpo da requisição.
 *
 * Camada: infra. A credencial do modelo é resolvida no servidor.
 */
import 'server-only';
import {
  LlmError,
  type LlmClient,
  type LlmRequest,
  type LlmStreamEvent,
  type LlmToolCall,
  type LlmUsage,
} from '@/core/ai/llm-client';

export interface DeepSeekConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  /** Sem nenhum token neste prazo, desiste. */
  firstTokenTimeoutMs?: number;
  totalTimeoutMs?: number;
  retryDelayMs?: number;
}

interface StreamChunk {
  model?: string;
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_cache_hit_tokens?: number;
    prompt_cache_miss_tokens?: number;
  } | null;
}

function httpError(status: number): LlmError {
  const code = status === 401 || status === 403 ? 'AUTH'
    : status === 402 ? 'BALANCE'
      : status === 429 ? 'RATE_LIMIT'
        : status === 400 || status === 422 ? 'BAD_REQUEST'
          : 'UNAVAILABLE';
  return new LlmError(code, `DeepSeek respondeu HTTP ${status}.`, status);
}

function toUsage(usage: NonNullable<StreamChunk['usage']>): LlmUsage {
  const hit = usage.prompt_cache_hit_tokens ?? 0;
  return {
    cacheHitTokens: hit,
    cacheMissTokens: usage.prompt_cache_miss_tokens ?? Math.max(0, (usage.prompt_tokens ?? 0) - hit),
    outputTokens: usage.completion_tokens ?? 0,
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class DeepSeekClient implements LlmClient {
  constructor(private readonly config: DeepSeekConfig) {}

  async *stream(request: LlmRequest): AsyncGenerator<LlmStreamEvent> {
    for (let attempt = 1; ; attempt++) {
      let sentText = false;
      try {
        for await (const event of this.attempt(request)) {
          if (event.type === 'content') sentText = true;
          yield event;
        }
        return;
      } catch (error) {
        const failure = request.signal?.aborted ? new LlmError('ABORTED', 'Cancelado pelo usuário.')
          : error instanceof LlmError ? error
            : new LlmError('UNAVAILABLE', 'Falha de rede ao chamar a DeepSeek.');
        const retryable = failure.code === 'UNAVAILABLE' || failure.code === 'TIMEOUT';
        if (sentText || attempt >= 2 || !retryable) throw failure;
        await wait(this.config.retryDelayMs ?? 1000);
      }
    }
  }

  private async *attempt(request: LlmRequest): AsyncGenerator<LlmStreamEvent> {
    if (request.signal?.aborted) throw new LlmError('ABORTED', 'Cancelado pelo usuário.');
    const controller = new AbortController();
    const timeout = () => controller.abort(new LlmError('TIMEOUT', 'A DeepSeek não respondeu a tempo.'));
    const cancel = () => controller.abort(new LlmError('ABORTED', 'Cancelado pelo usuário.'));
    const firstToken = setTimeout(timeout, this.config.firstTokenTimeoutMs ?? 25_000);
    const total = setTimeout(timeout, this.config.totalTimeoutMs ?? 60_000);
    request.signal?.addEventListener('abort', cancel, { once: true });
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

    try {
      const response = await fetch(`${this.config.baseUrl}/chat/completions`, {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: `Bearer ${this.config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.config.model,
          messages: request.messages,
          // O padrão da API é raciocínio LIGADO: desligar corta custo e latência.
          thinking: { type: 'disabled' },
          temperature: 0,
          max_tokens: request.maxTokens,
          stream: true,
          stream_options: { include_usage: true },
          user_id: request.userKey,
          ...(request.tools.length ? { tools: request.tools, tool_choice: request.toolChoice } : {}),
        }),
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!response.ok || !response.body) throw httpError(response.status);

      reader = response.body.getReader();
      const decoder = new TextDecoder();
      const calls: LlmToolCall[] = [];
      let buffer = '';
      let content = '';
      let model = this.config.model;
      let finishReason = '';
      let usage: LlmUsage | null = null;
      let finished = false;

      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        for (let newline = buffer.indexOf('\n'); newline >= 0; newline = buffer.indexOf('\n')) {
          const line = buffer.slice(0, newline).replace(/\r$/, '');
          buffer = buffer.slice(newline + 1);
          // Linhas em branco e comentários ": keep-alive" não são dados.
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') {
            finished = true;
            break;
          }
          const chunk = JSON.parse(data) as StreamChunk;
          clearTimeout(firstToken);
          if (chunk.model) model = chunk.model;
          if (chunk.usage) usage = toUsage(chunk.usage);
          const choice = chunk.choices?.[0];
          if (!choice) continue;
          for (const part of choice.delta?.tool_calls ?? []) {
            const index = part.index ?? 0;
            calls[index] ??= { id: part.id ?? `call_${index}`, type: 'function', function: { name: '', arguments: '' } };
            if (part.id) calls[index].id = part.id;
            calls[index].function.name += part.function?.name ?? '';
            calls[index].function.arguments += part.function?.arguments ?? '';
          }
          if (choice.finish_reason) finishReason = choice.finish_reason;
          if (choice.delta?.content) {
            content += choice.delta.content;
            yield { type: 'content', text: choice.delta.content };
          }
        }
      }

      if (!finishReason || finishReason === 'insufficient_system_resource' || finishReason === 'aborted') {
        throw new LlmError('UNAVAILABLE', 'A DeepSeek interrompeu a resposta.');
      }
      yield { type: 'done', finishReason, content, toolCalls: calls.filter(Boolean), usage, model };
    } catch (error) {
      if (controller.signal.aborted && controller.signal.reason instanceof LlmError) throw controller.signal.reason;
      throw error;
    } finally {
      clearTimeout(firstToken);
      clearTimeout(total);
      request.signal?.removeEventListener('abort', cancel);
      await reader?.cancel().catch(() => {});
    }
  }
}
