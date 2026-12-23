import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenFinanceConnection, OpenFinanceSource } from '@/core/entities/open-finance';
import type { OpenFinanceRepository } from '@/core/repositories/open-finance-repository';
import { OpenFinanceUseCases } from '@/core/use-cases/open-finance/connection';
import { PluggyOpenFinanceProvider } from '@/infra/open-finance/pluggy';

vi.mock('server-only', () => ({}));

const connectionId = '01111111-0000-4000-8000-000000000001';
const itemId = '02222222-0000-4000-8000-000000000002';
const accountId = '03333333-0000-4000-8000-000000000003';
const otherAccountId = '04444444-0000-4000-8000-000000000004';
const postedId = '05555555-0000-4000-8000-000000000005';
const pendingId = '06666666-0000-4000-8000-000000000006';
const period = { start: '2026-11-01', end: '2026-11-30' };
const personal = { id: 601, type: 'PERSONAL_BANK', name: 'Banco PF', country: 'BR', isOpenFinance: true, products: ['ACCOUNTS', 'TRANSACTIONS'] };
const meuPluggy = { id: 200, type: 'PERSONAL_BANK', name: 'MeuPluggy', country: 'BR', isOpenFinance: false, products: ['ACCOUNTS', 'TRANSACTIONS'] };
const business = { ...personal, id: 602, type: 'BUSINESS_BANK', name: 'Banco PJ' };

beforeEach(() => {
  vi.stubEnv('PLUGGY_CLIENT_ID', 'fake-client');
  vi.stubEnv('PLUGGY_CLIENT_SECRET', 'fake-secret');
  vi.stubEnv('PLUGGY_OAUTH_REDIRECT_URL', 'https://app.example.com/dashboard/instituicoes-financeiras?openFinance=1');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockApi() {
  let owner = connectionId;
  let executionStatus = 'SUCCESS';
  let lastUpdatedAt = '2026-11-30T12:00:00.000Z';
  let connector = business;
  let removed = false;
  let status = 'UPDATED';
  const requests = vi.fn(async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/auth') return Response.json({ apiKey: 'fake-api-key' });
    if (pathname === '/connectors') return Response.json({ results: [personal, business, { ...personal, id: 200, isOpenFinance: false }, { ...business, id: 650, isSandbox: true }, { ...business, id: 651, products: ['ACCOUNTS'] }] });
    if (pathname === '/connect_token') return Response.json({ accessToken: 'short-lived-token' });
    if (pathname === `/items/${itemId}`) {
      if (init?.method === 'DELETE') { removed = true; return new Response(null, { status: 204 }); }
      if (init?.method === 'PATCH') status = 'UPDATING';
      if (removed) return new Response(null, { status: 404 });
      return Response.json({ id: itemId, connector, clientUserId: owner, status, executionStatus, lastUpdatedAt });
    }
    if (pathname === '/accounts') return Response.json({ results: [
      { id: accountId, itemId, type: 'BANK', name: 'Conta corrente', number: '1234567' },
      { id: otherAccountId, itemId, type: 'CREDIT', name: 'Cartão' },
    ] });
    if (pathname === '/v2/transactions') {
      const movement = { id: postedId, accountId, date: '2026-11-30T00:00:00.000Z', description: 'Transferência', amount: 12.35, type: 'DEBIT', status: 'POSTED', currencyCode: 'BRL' };
      return Response.json(searchParams.get('after') ? { next: null, results: [movement] } : {
        next: '?accountId=ignored&after=next%2Fpage%3D',
        results: [movement, movement, { ...movement, id: pendingId, status: 'PENDING' }, { ...movement, accountId: otherAccountId }],
      });
    }
    throw new Error(`Endpoint inesperado no teste: ${pathname}`);
  });
  vi.stubGlobal('fetch', requests);
  return {
    requests,
    revoke: () => { executionStatus = 'USER_AUTHORIZATION_REVOKED'; },
    finish: (next: string) => { status = next; },
    synchronize: () => { lastUpdatedAt = '2026-11-30T13:00:00.000Z'; },
    viaMeuPluggy: () => { connector = meuPluggy; },
    personalAccount: () => { connector = personal; },
    otherOwner: () => { owner = 'other-connection'; },
    removed: () => removed,
  };
}

function setup() {
  const api = mockApi();
  const connections = new Map<string, OpenFinanceConnection>();
  let source: OpenFinanceSource = 'bank';
  const repository: OpenFinanceRepository = {
    async getSource() { return source; },
    async setSource(_companyId, next) { source = next; },
    async find(companyId) { return connections.get(companyId) ?? null; },
    async create(companyId, profile) {
      const connection = { id: connectionId, profile, item_id: null, account_id: null };
      connections.set(companyId, connection);
      return connection;
    },
    async attachItem(connection, itemId) { connection.item_id = itemId; return true; },
    async selectAccount(connection, accountId) { connection.account_id = accountId; return true; },
    async remove(connection) {
      const companyId = [...connections].find(([, value]) => value === connection)?.[0];
      return companyId ? connections.delete(companyId) : false;
    },
  };
  return { ...api, cases: new OpenFinanceUseCases(repository, new PluggyOpenFinanceProvider()) };
}

describe('Extrato de uma conta por Open Finance', () => {
  it('autoriza PF e PJ usando somente conectores regulados com extrato', async () => {
    const { cases, requests, personalAccount } = setup();
    const result = await cases.start('empresa', 'PF');
    expect(result).toEqual({ token: 'short-lived-token', connectorIds: [601], itemId: null });
    expect(requests.mock.calls.find(([url]) => url.endsWith('/connect_token'))?.[1]?.body).toBe(JSON.stringify({
      options: { clientUserId: connectionId, oauthRedirectUri: 'https://app.example.com/dashboard/instituicoes-financeiras?openFinance=1', avoidDuplicates: true },
    }));
    await expect(cases.attach('empresa', itemId)).rejects.toMatchObject({ statusCode: 403 });
    personalAccount();
    await expect(cases.attach('empresa', itemId)).resolves.toBeNull();
    await expect(cases.start('empresa', 'PJ')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('recusa vínculo de outro titular de conexão e de cartão, com leitura isolada por empresa', async () => {
    const { cases, otherOwner } = setup();
    expect((await cases.start('empresa', 'PJ')).connectorIds).toEqual([602]);
    await cases.attach('empresa', itemId);
    expect((await cases.getConnection('empresa')).connection?.accounts).toEqual([{ id: accountId, name: 'Conta corrente', suffix: '4567' }]);
    await expect(cases.selectAccount('empresa', otherAccountId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(cases.selectAccount('empresa', accountId)).resolves.toBeNull();
    await expect(cases.getStatement('outra empresa', period)).resolves.toEqual({ status: 'not-connected' });
    otherOwner();
    await expect(cases.getStatement('empresa', period)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('filtra pendências, deduplica, pagina pela conta vinculada e renova o extrato depois do sync', async () => {
    const { cases, requests, synchronize, revoke, removed } = setup();
    await cases.start('empresa', 'PJ');
    await cases.attach('empresa', itemId);
    await cases.selectAccount('empresa', accountId);

    const statement = await cases.getStatement('empresa', period);
    expect(statement).toMatchObject({ status: 'ready', nextCursor: 'next/page=', movements: [
      { id: postedId, date: '2026-11-30', amount: -12.35, currency: 'BRL' },
    ] });
    const movementsRequests = () => requests.mock.calls.filter(([url]) => url.includes('/v2/transactions'));
    await expect(cases.getStatement('empresa', period)).resolves.toEqual(statement);
    expect(movementsRequests()).toHaveLength(1);
    await expect(cases.getStatement('empresa', { ...period, cursor: 'next/page=' })).resolves.toMatchObject({ nextCursor: null });
    expect(new URL(movementsRequests()[1][0]).searchParams.get('accountId')).toBe(accountId);
    synchronize();
    await cases.getStatement('empresa', period);
    expect(movementsRequests()).toHaveLength(3);
    revoke();
    await expect(cases.getStatement('empresa', period)).resolves.toEqual({ status: 'reauthorize' });
    expect(movementsRequests()).toHaveLength(3);
    await cases.disconnect('empresa');
    expect(removed()).toBe(true);
  });

  it('no modo grátis, conecta conta PJ pelo Meu Pluggy sem atualização manual nem renovação por aqui', async () => {
    const { cases, requests, viaMeuPluggy, otherOwner } = setup();
    await expect(cases.setSource('empresa', 'meu-pluggy')).resolves.toEqual({ enabled: true, source: 'meu-pluggy', connected: false });
    expect(await cases.getConnection('empresa')).toEqual({ enabled: true, source: 'meu-pluggy', connection: null });
    expect((await cases.start('empresa', 'PJ')).connectorIds).toEqual([200]);
    await expect(cases.attach('empresa', itemId)).rejects.toMatchObject({ statusCode: 409 });
    viaMeuPluggy();
    await cases.attach('empresa', itemId);
    await expect(cases.setSource('empresa', 'bank')).rejects.toMatchObject({ statusCode: 409 });
    await cases.selectAccount('empresa', accountId);
    expect((await cases.getConnection('empresa')).connection).toMatchObject({ status: 'connected', source: 'meu-pluggy' });
    await expect(cases.getStatement('empresa', period)).resolves.toMatchObject({ status: 'ready', source: 'meu-pluggy' });
    await expect(cases.refresh('empresa')).resolves.toMatchObject({ status: 'automatic' });
    expect(requests.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
    await expect(cases.start('empresa', 'PJ')).rejects.toMatchObject({ statusCode: 409 });
    otherOwner();
    await expect(cases.getStatement('empresa', period)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('atualiza o banco a pedido, sem repetir pedido em andamento ou recente', async () => {
    const { cases, requests, finish, revoke, otherOwner } = setup();
    const updates = () => requests.mock.calls.filter(([, init]) => init?.method === 'PATCH');
    await expect(cases.refresh('empresa')).rejects.toMatchObject({ statusCode: 404 });
    await cases.start('empresa', 'PJ');
    await cases.attach('empresa', itemId);
    await expect(cases.refresh('empresa')).rejects.toMatchObject({ statusCode: 409 });
    await cases.selectAccount('empresa', accountId);

    vi.useFakeTimers({ now: new Date('2026-11-30T12:59:00.000Z'), toFake: ['Date'] });
    try {
      await expect(cases.refresh('empresa')).resolves.toMatchObject({ status: 'recent' });
      expect(updates()).toHaveLength(0);
      vi.setSystemTime(new Date('2026-11-30T13:01:00.000Z'));
      await expect(cases.refresh('empresa')).resolves.toMatchObject({ status: 'updating' });
      await expect(cases.refresh('empresa')).resolves.toMatchObject({ status: 'updating' });
      expect(updates()).toHaveLength(1);
      expect(updates()[0][1]?.body).toBe('{}');
      await expect(cases.getRefresh('empresa')).resolves.toMatchObject({ status: 'updating' });
      finish('UPDATED');
      await expect(cases.getRefresh('empresa')).resolves.toMatchObject({ status: 'updated' });
      finish('OUTDATED');
      await expect(cases.getRefresh('empresa')).resolves.toMatchObject({ status: 'failed' });
      revoke();
      await expect(cases.refresh('empresa')).resolves.toMatchObject({ status: 'reauthorize' });
      expect(updates()).toHaveLength(1);
      otherOwner();
      await expect(cases.refresh('empresa')).rejects.toMatchObject({ statusCode: 403 });
    } finally {
      vi.useRealTimers();
    }
  });
});
