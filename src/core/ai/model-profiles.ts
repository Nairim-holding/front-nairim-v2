import { NotFoundError, ValidationError } from '@/core/errors/domain-errors';
import { AI_PROVIDERS, type AiProviderId } from '@/core/ai/providers';

export const ENV_PROFILE = 'env';
export interface ModelOption {
  id: string; label: string; model: string; provider: AiProviderId;
  /** Há tarifa para estimar o gasto (tabela da DeepSeek ou preço informado no cadastro). */
  priced: boolean;
}
export interface ModelUsage {
  hits: number; misses: number; output: number; calls: number; costMicros: number;
}
export interface DailyUsage { day: string; tokens: number; costMicros: number }
/** Preço em milionésimos de dólar por 1 milhão de tokens. */
export interface ModelPrice { input: number; output: number }
export interface NewModelProfile {
  label: string; provider: AiProviderId; model: string; apiKey?: string; baseUrl?: string; price?: ModelPrice;
}
export interface StoredProfile {
  id: string; label: string; model: string; provider: AiProviderId; baseUrl: string | null; price: ModelPrice | null;
}
export interface ProfileSecret {
  encrypted_api_key: string | null; provider: string; base_url: string | null;
  input_price_micros: number | null; output_price_micros: number | null;
}
/** Credencial e destino de um modelo. Só no servidor; nunca sai por uma action. */
export interface ResolvedProfile {
  apiKey: string; model: string; provider: AiProviderId; baseUrl: string; price: ModelPrice | null;
}
export interface ModelProfileStore {
  list(companyId: string, hasDefaultKey: boolean): Promise<ModelOption[]>;
  preferred(companyId: string, userId: string): Promise<string | null>;
  choose(companyId: string, userId: string, id: string | null): Promise<void>;
  add(companyId: string, profile: StoredProfile, encryptedKey: string | null): Promise<void>;
  remove(companyId: string, id: string): Promise<boolean>;
  secret(companyId: string, id: string): Promise<ProfileSecret | null>;
  usage(companyId: string, today: Date): Promise<{
    today: ModelUsage; month: ModelUsage; total: ModelUsage; cap: number | null; daily: DailyUsage[];
  }>;
}

interface ModelDependencies {
  store: ModelProfileStore;
  defaultKey: string;
  defaultModel: string;
  defaultBaseUrl: string;
  id(): string;
  verify(profile: ResolvedProfile): Promise<void>;
  seal(key: string, companyId: string, id: string): string;
  open(ciphertext: string, companyId: string, id: string): string;
}

const trimUrl = (url: string) => url.replace(/\/+$/, '');

export class ModelProfiles {
  constructor(private readonly deps: ModelDependencies) {}

  private async options(companyId: string) {
    const { defaultKey, defaultModel, store } = this.deps;
    const profiles = await store.list(companyId, !!defaultKey);
    if (defaultKey) profiles.unshift({ id: ENV_PROFILE, label: 'Padrão', model: defaultModel, provider: 'deepseek', priced: true });
    return profiles;
  }

  async current(companyId: string, userId: string) {
    const [options, preferred] = await Promise.all([
      this.options(companyId), this.deps.store.preferred(companyId, userId),
    ]);
    const currentId = options.find(p => p.id === preferred)?.id ?? options[0]?.id ?? null;
    return { options, currentId };
  }

  async choose(companyId: string, userId: string, id: string) {
    if (!(await this.options(companyId)).some(p => p.id === id)) throw new NotFoundError('Modelo indisponível.');
    await this.deps.store.choose(companyId, userId, id === ENV_PROFILE ? null : id);
  }

  async register(companyId: string, input: NewModelProfile) {
    const { label, provider, model, apiKey, price } = input;
    const id = this.deps.id();
    // A chave do servidor é da DeepSeek: outro provedor precisa da própria chave.
    const key = apiKey || (provider === 'deepseek' ? this.deps.defaultKey : '');
    if (!key) throw new ValidationError('Informe a chave da API do provedor.');
    if (label.includes(key) || label.toLowerCase() === 'padrão') throw new ValidationError('Escolha outro nome para o modelo.');
    const fixedUrl = AI_PROVIDERS[provider].baseUrl;
    const baseUrl = fixedUrl ?? (input.baseUrl ? trimUrl(input.baseUrl) : '');
    if (!baseUrl) throw new ValidationError('Informe a URL da API do provedor.');
    const encrypted = apiKey ? this.deps.seal(apiKey, companyId, id) : null;
    await this.deps.verify({
      apiKey: key, model, provider, price: price ?? null,
      baseUrl: provider === 'deepseek' ? this.deps.defaultBaseUrl : baseUrl,
    });
    await this.deps.store.add(companyId, {
      id, label, model, provider, baseUrl: fixedUrl ? null : baseUrl, price: price ?? null,
    }, encrypted);
  }

  async remove(companyId: string, id: string) {
    if (id === ENV_PROFILE || !await this.deps.store.remove(companyId, id)) throw new NotFoundError('Modelo indisponível.');
  }

  /** Uso interno no servidor. Nunca retornar a credencial por uma action. */
  async resolve(companyId: string, userId: string, explicitId?: string): Promise<ResolvedProfile> {
    const { options, currentId } = await this.current(companyId, userId);
    const profile = options.find(p => p.id === (explicitId ?? currentId));
    if (!profile) throw new NotFoundError('Nenhum modelo disponível.');
    if (profile.id === ENV_PROFILE) {
      if (!this.deps.defaultKey) throw new ValidationError('Chave do modelo indisponível.');
      return { apiKey: this.deps.defaultKey, model: profile.model, provider: 'deepseek', baseUrl: this.deps.defaultBaseUrl, price: null };
    }
    const row = await this.deps.store.secret(companyId, profile.id);
    if (!row) throw new NotFoundError('Modelo indisponível.');
    const apiKey = row.encrypted_api_key !== null
      ? this.deps.open(row.encrypted_api_key, companyId, profile.id)
      : profile.provider === 'deepseek' ? this.deps.defaultKey : '';
    if (!apiKey) throw new ValidationError('Chave do modelo indisponível.');
    const baseUrl = profile.provider === 'deepseek' ? this.deps.defaultBaseUrl
      : AI_PROVIDERS[profile.provider].baseUrl ?? row.base_url;
    if (!baseUrl) throw new ValidationError('URL do provedor indisponível.');
    const price = row.input_price_micros !== null && row.output_price_micros !== null
      ? { input: row.input_price_micros, output: row.output_price_micros } : null;
    return { apiKey, model: profile.model, provider: profile.provider, baseUrl: trimUrl(baseUrl), price };
  }

  usage(companyId: string, today: Date) {
    return this.deps.store.usage(companyId, today);
  }
}
