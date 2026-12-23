import 'server-only';
import { z } from 'zod';
import type { OpenFinanceConnection, OpenFinancePeriod, OpenFinanceProfile, OpenFinanceSource, OpenFinanceStatementPage } from '@/core/entities/open-finance';
import { DomainError } from '@/core/errors/domain-errors';
import type { OpenFinanceProvider } from '@/core/repositories/open-finance-repository';

const PLUGGY_API = 'https://api.pluggy.ai';
/** Conector que lê a conta já autorizada no Meu Pluggy. */
const MEU_PLUGGY_CONNECTOR_ID = 200;
const products = ['ACCOUNTS', 'TRANSACTIONS'];

const connectorSchema = z.object({
  id: z.number(),
  type: z.string(),
  name: z.string(),
  country: z.string().nullish(),
  isOpenFinance: z.boolean().optional(),
  isSandbox: z.boolean().optional(),
  products: z.array(z.string()).default([]),
});

const itemSchema = z.object({
  id: z.string().uuid(),
  clientUserId: z.string().nullish(),
  connector: connectorSchema,
  status: z.string().nullish(),
  executionStatus: z.string().nullish(),
  consentExpiresAt: z.string().nullish(),
  lastUpdatedAt: z.string().nullish(),
  nextAutoSyncAt: z.string().nullish(),
});

const accountsSchema = z.object({ results: z.array(z.object({
  id: z.string().uuid(),
  itemId: z.string().uuid(),
  type: z.string(),
  name: z.string(),
  number: z.string().nullish(),
})) });

const movementsSchema = z.object({
  next: z.string().nullable(),
  results: z.array(z.object({
    id: z.string().uuid(),
    accountId: z.string().uuid(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}(T|$)/),
    description: z.string(),
    amount: z.number().finite(),
    type: z.enum(['CREDIT', 'DEBIT']),
    status: z.string().nullish(),
    currencyCode: z.string().regex(/^[A-Z]{3}$/).nullish(),
  })),
});

class PluggyError extends DomainError {
  readonly statusCode = 503;
}

function getProfile(connector: z.infer<typeof connectorSchema>): OpenFinanceProfile | null {
  if (connector.isOpenFinance !== true || connector.isSandbox || connector.country !== 'BR') return null;
  if (!products.every((product) => connector.products.includes(product))) return null;
  if (connector.type === 'PERSONAL_BANK') return 'PF';
  if (connector.type === 'BUSINESS_BANK') return 'PJ';
  return null;
}

export class PluggyOpenFinanceProvider implements OpenFinanceProvider {
  private auth: { key: string; expiresAt: number } | undefined;
  private authRequest: Promise<string> | undefined;
  private statementPages = new Map<string, { request: Promise<OpenFinanceStatementPage>; expiresAt: number }>();

  isConfigured() {
    return Boolean(process.env.PLUGGY_CLIENT_ID && process.env.PLUGGY_CLIENT_SECRET && process.env.PLUGGY_OAUTH_REDIRECT_URL);
  }

  async getConnectorIds(profile: OpenFinanceProfile, source: OpenFinanceSource) {
    if (source === 'meu-pluggy') return [MEU_PLUGGY_CONNECTOR_ID];
    const response = await this.request('/connectors?isOpenFinance=true');
    const { results } = await this.parse(response, z.object({ results: z.array(connectorSchema) }));
    return results.filter((connector) => getProfile(connector) === profile).map((connector) => connector.id);
  }

  async createConnectToken(connection: OpenFinanceConnection) {
    const redirectUrl = z.string().url().safeParse(process.env.PLUGGY_OAUTH_REDIRECT_URL);
    if (!redirectUrl.success || !redirectUrl.data.startsWith('https://')) {
      throw new PluggyError('Configure o endereço HTTPS de retorno do Open Finance.');
    }
    const response = await this.request('/connect_token', {
      method: 'POST',
      body: JSON.stringify({
        ...(connection.item_id && { itemId: connection.item_id }),
        options: { clientUserId: connection.id, oauthRedirectUri: redirectUrl.data, avoidDuplicates: true },
      }),
    });
    const { accessToken } = await this.parse(response, z.object({ accessToken: z.string().min(1) }));
    return accessToken;
  }

  async getItem(itemId: string) {
    const response = await this.request(`/items/${encodeURIComponent(itemId)}`);
    if (response.status === 404) return null;
    const item = await this.parse(response, itemSchema);
    return {
      id: item.id,
      clientUserId: item.clientUserId ?? null,
      connector: {
        name: item.connector.name,
        source: item.connector.id === MEU_PLUGGY_CONNECTOR_ID ? 'meu-pluggy' as const : 'bank' as const,
        profile: getProfile(item.connector),
      },
      status: item.status ?? null,
      executionStatus: item.executionStatus ?? null,
      lastUpdatedAt: item.lastUpdatedAt ?? null,
      nextAutoSyncAt: item.nextAutoSyncAt ?? null,
      consentExpiresAt: item.consentExpiresAt ?? null,
    };
  }

  async updateItem(itemId: string) {
    const response = await this.request(`/items/${encodeURIComponent(itemId)}`, { method: 'PATCH', body: '{}' });
    if (response.status === 409) throw new PluggyError('A Pluggy ainda não liberou uma nova atualização. Tente novamente mais tarde.');
    if (!response.ok) throw new PluggyError('A Pluggy recusou a atualização. Tente mais tarde e, se continuar, confira o plano da conta na Pluggy.');
  }

  async getAccounts(itemId: string) {
    const response = await this.request(`/accounts?${new URLSearchParams({ itemId, type: 'BANK' })}`);
    const { results } = await this.parse(response, accountsSchema);
    return results.filter((account) => account.type === 'BANK' && account.itemId === itemId).map((account) => ({
      id: account.id,
      name: account.name,
      suffix: account.number?.replace(/\D/g, '').slice(-4) || null,
    }));
  }

  getMovements(accountId: string, period: OpenFinancePeriod, lastUpdatedAt: string | null) {
    const key = JSON.stringify([accountId, period.start, period.end, period.cursor, lastUpdatedAt]);
    const cached = this.statementPages.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.request;

    const request = this.fetchMovements(accountId, period).catch((error: unknown) => {
      if (this.statementPages.get(key)?.request === request) this.statementPages.delete(key);
      throw error;
    });
    this.statementPages.delete(key);
    this.statementPages.set(key, { request, expiresAt: Date.now() + (lastUpdatedAt ? 15 * 60_000 : 30_000) });
    if (this.statementPages.size > 64) {
      const oldestKey = this.statementPages.keys().next().value;
      if (oldestKey) this.statementPages.delete(oldestKey);
    }
    return request;
  }

  private async fetchMovements(accountId: string, period: OpenFinancePeriod) {
    const params = new URLSearchParams({ accountId, dateFrom: period.start, dateTo: period.end });
    if (period.cursor) params.set('after', period.cursor);
    const response = await this.request(`/v2/transactions?${params}`);
    const { results, next } = await this.parse(response, movementsSchema);
    const nextCursor = next?.startsWith('?') ? new URLSearchParams(next).get('after') : null;
    if (next && (!nextCursor || nextCursor === period.cursor)) throw new PluggyError('A Pluggy retornou uma paginação inválida.');

    const movements = new Map(results
      .filter((movement) => movement.accountId === accountId && movement.status === 'POSTED')
      .map((movement) => [movement.id, {
        id: movement.id,
        date: movement.date.slice(0, 10),
        description: movement.description,
        amount: movement.type === 'DEBIT' ? -Math.abs(movement.amount) : Math.abs(movement.amount),
        currency: movement.currencyCode ?? 'BRL',
      }]));
    return { movements: [...movements.values()], nextCursor };
  }

  async deleteItem(itemId: string) {
    const response = await this.request(`/items/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
    if (!response.ok && response.status !== 404) throw new PluggyError('Não foi possível desconectar a conta na Pluggy.');
  }

  private async request(path: string, init: RequestInit = {}) {
    const key = await this.authenticate();
    const request = (apiKey: string) => this.fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    });
    const response = await request(key);
    if (response.status !== 401) return response;
    if (this.auth?.key === key) this.auth = undefined;
    return request(await this.authenticate());
  }

  private async authenticate(): Promise<string> {
    if (!this.isConfigured()) throw new PluggyError('Open Finance ainda não foi configurado neste ambiente.');
    if (this.auth && this.auth.expiresAt > Date.now()) return this.auth.key;
    this.authRequest ??= this.fetch('/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: process.env.PLUGGY_CLIENT_ID, clientSecret: process.env.PLUGGY_CLIENT_SECRET }),
    }).then(async (response) => {
      const { apiKey } = await this.parse(response, z.object({ apiKey: z.string().min(1) }));
      this.auth = { key: apiKey, expiresAt: Date.now() + 90 * 60 * 1000 };
      return apiKey;
    }).finally(() => { this.authRequest = undefined; });
    return this.authRequest;
  }

  private async fetch(path: string, init: RequestInit) {
    try {
      return await fetch(`${PLUGGY_API}${path}`, { ...init, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    } catch {
      throw new PluggyError('A Pluggy está indisponível no momento. Tente novamente em instantes.');
    }
  }

  private async parse<T extends z.ZodTypeAny>(response: Response, schema: T): Promise<z.output<T>> {
    if (!response.ok) throw new PluggyError('Não foi possível consultar a Pluggy. Confira a configuração e o acesso ao plano Dados.');
    const data = await response.json().catch(() => null);
    const result = schema.safeParse(data);
    if (!result.success) throw new PluggyError('A Pluggy retornou uma resposta incompatível. Tente novamente mais tarde.');
    return result.data;
  }
}
