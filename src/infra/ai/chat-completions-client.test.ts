import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));

import type { LlmRequest, LlmStreamEvent } from '@/core/ai/llm-client';
import { ChatCompletionsClient } from './chat-completions-client';
import { costMicros, profileCost } from './pricing';

const client = () => new ChatCompletionsClient({ apiKey: 'chave-de-teste', baseUrl: 'https://llm.invalid', model: 'deepseek-flash', retryDelayMs: 1 });
const request: LlmRequest = {
  messages: [{ role: 'user', content: 'oi' }],
  tools: [{ type: 'function', function: { name: 'listar', description: 'x', parameters: {} } }],
  toolChoice: 'auto',
  userKey: 'abc123',
  maxTokens: 100,
};

/** Resposta SSE entregue em pedaços arbitrários. */
function sse(text: string, size = 7): Response {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new Response(new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(offset, offset += size));
    },
  }));
}
const data = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const delta = (value: object, finish: string | null = null) => data({ model: 'deepseek-flash', choices: [{ delta: value, finish_reason: finish }] });

async function collect(stream: AsyncGenerator<LlmStreamEvent>) {
  const events: LlmStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

afterEach(() => vi.unstubAllGlobals());

describe('cliente de Chat Completions', () => {
  it('junta a chamada de ferramenta, ignora keep-alive e lê o consumo do último pedaço', async () => {
    const fetch = vi.fn(async () => sse(
      ': keep-alive\n\n'
      + delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'listar', arguments: '{"lim' } }] })
      + delta({ tool_calls: [{ index: 0, function: { arguments: 'ite":5}' } }] })
      + data({
        choices: [{ delta: {}, finish_reason: 'tool_calls' }],
        usage: { prompt_tokens: 100, prompt_cache_hit_tokens: 80, prompt_cache_miss_tokens: 20, completion_tokens: 9 },
      })
      + 'data: [DONE]\n\n',
    ));
    vi.stubGlobal('fetch', fetch);

    const events = await collect(client().stream(request));
    expect(events).toEqual([{
      type: 'done',
      finishReason: 'tool_calls',
      content: '',
      toolCalls: [{ id: 'c1', type: 'function', function: { name: 'listar', arguments: '{"limite":5}' } }],
      usage: { cacheHitTokens: 80, cacheMissTokens: 20, outputTokens: 9 },
      model: 'deepseek-flash',
    }]);

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://llm.invalid/chat/completions');
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: 'deepseek-flash', thinking: { type: 'disabled' }, temperature: 0, stream: true,
      stream_options: { include_usage: true }, user_id: 'abc123', tool_choice: 'auto', max_tokens: 100,
    });
  });

  it('envia só parâmetros aceitos pela OpenAI e lê o cache no formato dela', async () => {
    const fetch = vi.fn(async () => sse(delta({ content: 'ok' }, 'stop')
      + data({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 30 } } })
      + 'data: [DONE]\n\n'));
    vi.stubGlobal('fetch', fetch);
    const openai = new ChatCompletionsClient({ apiKey: 'k', baseUrl: 'https://llm.invalid', model: 'gpt-5-mini', provider: 'openai' });
    const events = await collect(openai.stream(request));
    expect(events.at(-1)).toMatchObject({ usage: { cacheHitTokens: 30, cacheMissTokens: 20, outputTokens: 2 } });
    const body = JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toMatchObject({ model: 'gpt-5-mini', max_completion_tokens: 100, stream: true });
    expect(body).not.toHaveProperty('thinking');
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('user_id');
    expect(body).not.toHaveProperty('max_tokens');
  });

  it('transmite o texto aos poucos', async () => {
    vi.stubGlobal('fetch', async () => sse(delta({ content: 'Olá, ' }) + delta({ content: 'mundo.' }, 'stop') + 'data: [DONE]\n\n'));
    const events = await collect(client().stream(request));
    expect(events.map((event) => (event.type === 'content' ? event.text : event.content))).toEqual(['Olá, ', 'mundo.', 'Olá, mundo.']);
  });

  it.each([[401, 'AUTH'], [402, 'BALANCE'], [429, 'RATE_LIMIT'], [422, 'BAD_REQUEST']])('traduz HTTP %i sem repetir', async (status, code) => {
    const fetch = vi.fn(async () => new Response('{}', { status }));
    vi.stubGlobal('fetch', fetch);
    await expect(collect(client().stream(request))).rejects.toMatchObject({ code, status });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('tenta uma única vez de novo quando o provedor falha antes do texto', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(sse(delta({ content: 'ok' }, 'stop')));
    vi.stubGlobal('fetch', fetch);
    await expect(collect(client().stream(request))).resolves.toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('não repete depois de já ter enviado texto', async () => {
    const fetch = vi.fn(async () => sse(delta({ content: 'metade' })));
    vi.stubGlobal('fetch', fetch);
    await expect(collect(client().stream(request))).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('respeita o cancelamento do usuário', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(collect(client().stream({ ...request, signal: controller.signal }))).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

describe('custo estimado', () => {
  const usage = { cacheHitTokens: 1_000_000, cacheMissTokens: 1_000_000, outputTokens: 1_000_000 };
  it('usa a tabela fora de pico e dobra no pico (UTC, dias úteis)', () => {
    expect(costMicros(usage, 'deepseek-flash', new Date('2026-12-11T15:00:00Z'))).toBe(753_000);
    expect(costMicros(usage, 'deepseek-flash', new Date('2026-12-11T02:00:00Z'))).toBe(1_506_000);
    expect(costMicros(usage, 'deepseek-flash', new Date('2026-12-12T02:00:00Z'))).toBe(753_000);
  });

  it('usa o preço do cadastro e não estima modelos de outros provedores sem preço', () => {
    const at = new Date('2026-12-11T02:00:00Z');
    // Cache conta como entrada: estimativa conservadora.
    expect(profileCost({ provider: 'openai', price: { input: 250_000, output: 2_000_000 } })(usage, 'gpt-5-mini', at)).toBe(2_500_000);
    expect(profileCost({ provider: 'openai', price: null })(usage, 'gpt-5-mini', at)).toBe(0);
    expect(profileCost({ provider: 'deepseek', price: null })(usage, 'deepseek-flash', at)).toBe(1_506_000);
  });
});
