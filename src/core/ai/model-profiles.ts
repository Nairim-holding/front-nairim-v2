import { NotFoundError, ValidationError } from '@/core/errors/domain-errors';

export const DEEPSEEK_MODELS = ['deepseek-flash', 'deepseek-v4-pro'] as const;
export const ENV_PROFILE = 'env';
export interface ModelOption { id: string; label: string; model: string }
export interface ModelUsage {
  hits: number; misses: number; output: number; calls: number; costMicros: number;
}
export interface ModelProfileStore {
  list(companyId: string, hasDefaultKey: boolean): Promise<ModelOption[]>;
  preferred(companyId: string, userId: string): Promise<string | null>;
  choose(companyId: string, userId: string, id: string | null): Promise<void>;
  add(companyId: string, profile: ModelOption, encryptedKey: string | null): Promise<void>;
  remove(companyId: string, id: string): Promise<boolean>;
  secret(companyId: string, id: string): Promise<{ encrypted_api_key: string | null } | null>;
  usage(companyId: string, today: Date): Promise<{ today: ModelUsage; month: ModelUsage; total: ModelUsage; cap: number | null }>;
}

interface ModelDependencies {
  store: ModelProfileStore;
  defaultKey: string;
  defaultModel: string;
  id(): string;
  verify(key: string, model: string): Promise<void>;
  seal(key: string, companyId: string, id: string): string;
  open(ciphertext: string, companyId: string, id: string): string;
}

export class ModelProfiles {
  constructor(private readonly deps: ModelDependencies) {}

  private async options(companyId: string) {
    const { defaultKey, defaultModel, store } = this.deps;
    const profiles = await store.list(companyId, !!defaultKey);
    if (defaultKey) profiles.unshift({ id: ENV_PROFILE, label: 'Padrão', model: defaultModel });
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

  async register(companyId: string, label: string, model: string, apiKey?: string) {
    const id = this.deps.id();
    const key = apiKey || this.deps.defaultKey;
    if (!key) throw new ValidationError('Informe uma chave da DeepSeek.');
    if (label.includes(key) || label.toLowerCase() === 'padrão') throw new ValidationError('Escolha outro nome para o modelo.');
    const encrypted = apiKey ? this.deps.seal(apiKey, companyId, id) : null;
    await this.deps.verify(key, model);
    await this.deps.store.add(companyId, { id, label, model }, encrypted);
  }

  async remove(companyId: string, id: string) {
    if (id === ENV_PROFILE || !await this.deps.store.remove(companyId, id)) throw new NotFoundError('Modelo indisponível.');
  }

  /** Uso interno no servidor. Nunca retornar a credencial por uma action. */
  async resolve(companyId: string, userId: string, explicitId?: string) {
    const { options, currentId } = await this.current(companyId, userId);
    const profile = options.find(p => p.id === (explicitId ?? currentId));
    if (!profile) throw new NotFoundError('Nenhum modelo disponível.');
    let apiKey = this.deps.defaultKey;
    if (profile.id !== ENV_PROFILE) {
      const row = await this.deps.store.secret(companyId, profile.id);
      if (!row) throw new NotFoundError('Modelo indisponível.');
      if (row.encrypted_api_key !== null) apiKey = this.deps.open(row.encrypted_api_key, companyId, profile.id);
    }
    if (!apiKey) throw new ValidationError('Chave do modelo indisponível.');
    return { apiKey, model: profile.model };
  }

  usage(companyId: string, today: Date) {
    return this.deps.store.usage(companyId, today);
  }
}
