/**
 * Adaptador da Search API da DeepSeek para a porta {@link WebSearchClient}: mesma
 * chave do modelo, cobrada por busca com resultado. Nunca registra a consulta.
 *
 * Camada: infra. A credencial do modelo é resolvida no servidor.
 */
import 'server-only';
import type { WebResult, WebSearchClient } from '@/core/ai/ports';

export class WebSearchError extends Error {
  override name = 'WebSearchError';
  constructor(readonly status?: number) {
    super(`A busca na internet falhou${status ? ` (HTTP ${status})` : ''}.`);
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export class DeepSeekSearchClient implements WebSearchClient {
  constructor(private readonly config: { apiKey: string; baseUrl: string; timeoutMs?: number }) {}

  async search(query: string): Promise<WebResult[]> {
    const response = await fetch(`${this.config.baseUrl}/v1/tools/search`, {
      method: 'POST',
      redirect: 'error',
      headers: { authorization: `Bearer ${this.config.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query, count: 8 }),
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 10_000),
    });
    if (!response.ok) throw new WebSearchError(response.status);
    const body = (await response.json()) as { results?: Record<string, unknown>[] };
    return (body.results ?? []).map((item) => ({
      title: text(item.title),
      url: text(item.url),
      summary: text(item.summary) || text(item.snippet),
      date: text(item.date) || null,
    }));
  }
}
