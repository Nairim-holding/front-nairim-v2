/**
 * Provedores de LLM aceitos no cadastro de modelos. Todos falam o formato de
 * Chat Completions da OpenAI; o que muda é a URL, alguns parâmetros e o que a
 * conta oferece (saldo e busca na internet só existem na DeepSeek).
 *
 * Camada: core (sem I/O; usado também pela tela).
 */

export const AI_PROVIDER_IDS = ['deepseek', 'openai', 'gemini', 'openrouter', 'groq', 'custom'] as const;
export type AiProviderId = typeof AI_PROVIDER_IDS[number];

export interface AiProvider {
  name: string;
  /** `null` = a URL vem do cadastro (provedor "Outro"). */
  baseUrl: string | null;
  /** Sugestões para o campo de modelo; qualquer nome aceito pelo provedor vale. */
  models: readonly string[];
  /** Consulta de saldo da conta (endpoint próprio da DeepSeek). */
  balance: boolean;
  /** Busca na internet do assistente (Search API da DeepSeek). */
  webSearch: boolean;
  keyPlaceholder: string;
}

export const AI_PROVIDERS: Record<AiProviderId, AiProvider> = {
  deepseek: {
    name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', models: ['deepseek-flash', 'deepseek-v4-pro'],
    balance: true, webSearch: true, keyPlaceholder: 'sk-…',
  },
  openai: {
    name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', models: ['gpt-5-mini', 'gpt-5', 'gpt-4.1-mini'],
    balance: false, webSearch: false, keyPlaceholder: 'sk-…',
  },
  gemini: {
    name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'], balance: false, webSearch: false, keyPlaceholder: 'AIza…',
  },
  openrouter: {
    name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1',
    models: ['anthropic/claude-sonnet-4.5', 'openai/gpt-5-mini', 'google/gemini-2.5-flash'],
    balance: false, webSearch: false, keyPlaceholder: 'sk-or-…',
  },
  groq: {
    name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', models: ['llama-3.3-70b-versatile'],
    balance: false, webSearch: false, keyPlaceholder: 'gsk_…',
  },
  custom: {
    name: 'Outro (compatível com OpenAI)', baseUrl: null, models: [],
    balance: false, webSearch: false, keyPlaceholder: '',
  },
};

export function isAiProvider(value: unknown): value is AiProviderId {
  return typeof value === 'string' && (AI_PROVIDER_IDS as readonly string[]).includes(value);
}

export function providerName(id: string): string {
  return isAiProvider(id) ? AI_PROVIDERS[id].name : id;
}

/**
 * URL própria do provedor "Outro": só HTTPS e só nomes públicos (nada de IP,
 * localhost ou domínio interno), porque o servidor fará chamadas para ela.
 */
export function isPublicApiUrl(value: string): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return false;
  if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host)) return false;
  return !/(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(host);
}
