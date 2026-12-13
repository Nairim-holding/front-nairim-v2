/**
 * Teste rápido da chave e do modelo da DeepSeek, com dados FICTÍCIOS (custa
 * frações de centavo). Confere chamada de ferramenta, resposta em streaming e
 * contagem de tokens/cache. Não usa o banco.
 *
 * Uso, na raiz do projeto, com a chave só no ambiente ou no .env:
 *   node --env-file=.env scripts/ai-smoke-test.mjs
 *
 * A chave nunca é impressa.
 */
const apiKey = process.env.DEEPSEEK_API_KEY;
const baseUrl = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
const model = process.env.DEEPSEEK_MODEL || 'deepseek-flash';

if (!apiKey) {
  console.error('Defina DEEPSEEK_API_KEY no ambiente ou no .env.');
  process.exit(1);
}

const tools = [{
  type: 'function',
  function: {
    name: 'total_vendas',
    description: 'Total vendido num mês.',
    parameters: {
      type: 'object',
      properties: { mes: { type: 'string', description: 'AAAA-MM' } },
      required: ['mes'],
      additionalProperties: false,
    },
  },
}];

async function call(messages) {
  const started = Date.now();
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      tools,
      tool_choice: 'auto',
      thinking: { type: 'disabled' },
      temperature: 0,
      max_tokens: 200,
      stream: true,
      stream_options: { include_usage: true },
      user_id: 'smoke-test',
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);

  let buffer = '';
  let content = '';
  let finish = '';
  let usage = null;
  let firstToken = null;
  const calls = [];
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
      const data = JSON.parse(line.slice(5));
      usage = data.usage ?? usage;
      const choice = data.choices?.[0];
      if (!choice) continue;
      firstToken ??= Date.now() - started;
      content += choice.delta?.content ?? '';
      for (const part of choice.delta?.tool_calls ?? []) {
        calls[part.index] ??= { id: part.id, type: 'function', function: { name: '', arguments: '' } };
        calls[part.index].function.name += part.function?.name ?? '';
        calls[part.index].function.arguments += part.function?.arguments ?? '';
      }
      finish = choice.finish_reason ?? finish;
    }
  }
  console.log(`  finish=${finish} 1º token=${firstToken} ms total=${Date.now() - started} ms`);
  console.log(`  tokens: cache=${usage?.prompt_cache_hit_tokens} fora do cache=${usage?.prompt_cache_miss_tokens} saída=${usage?.completion_tokens}`);
  return { content, calls };
}

const messages = [
  { role: 'system', content: 'Responda em português só com os resultados das ferramentas.' },
  { role: 'user', content: 'Quanto foi vendido em novembro de 2026?' },
];

console.log(`Modelo: ${model}\n1) Escolha da ferramenta`);
const first = await call(messages);
if (!first.calls.length) {
  console.error('  FALHOU: o modelo não chamou a ferramenta.');
  process.exit(1);
}
console.log(`  chamou ${first.calls[0].function.name}(${first.calls[0].function.arguments})`);

messages.push({ role: 'assistant', content: first.content || null, tool_calls: first.calls });
messages.push({ role: 'tool', tool_call_id: first.calls[0].id, content: JSON.stringify({ total_formatado: 'R$ 1.234,56' }) });

console.log('2) Resposta com o resultado');
const second = await call(messages);
console.log(`  resposta: ${second.content}`);
if (!second.content.includes('1.234,56')) {
  console.error('  FALHOU: a resposta não repetiu o valor da ferramenta.');
  process.exit(1);
}
console.log('OK');
