import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { AI_TERMS_VERSION } from '@/shared/data/ai-chat-terms';

const state = vi.hoisted(() => ({ url: '' }));
vi.mock('@prisma/adapter-pg', async original => {
  const actual = await original<typeof import('@prisma/adapter-pg')>();
  return { ...actual, PrismaPg: class extends actual.PrismaPg {
    constructor(config: { connectionString: string }) { super({ ...config, max: 1 }); }
  } };
});
vi.mock('@/infra/config/env', () => ({
  env: {
    get DATABASE_URL() { return state.url; },
    DEEPSEEK_API_KEY: 'test', DEEPSEEK_BASE_URL: 'https://llm.invalid', DEEPSEEK_MODEL: 'test', AI_CACHE_KEY_SECRET: 'test',
  },
  isAiChatConfigured: () => true,
}));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: 'test' }) }), headers: async () => new Headers(),
}));
vi.mock('@/infra/auth/jwt-service', () => ({
  jwtService: { verify: () => ({ id: 'user', company_id: 'a', name: 'Teste', email: 'teste@test.local', role: 'ADMIN', iat: 1, exp: 9999999999 }) },
}));

const date = '2026-12-10';
const period = { start: '2026-12-01', end: '2026-12-31', cursor: 'pagina2' };
const accountId = '01111111-0000-4000-8000-000000000001';
const itemId = '01111111-0000-4000-8000-000000000002';
const ref = { movementId: '01111111-0000-4000-8000-000000000003', period, date, amount: -123.45, institutionId: 'bank' };
const second = { ...ref, movementId: '01111111-0000-4000-8000-000000000004', amount: -120 };
const third = { ...ref, movementId: '01111111-0000-4000-8000-000000000005', amount: 80 };
const create = {
  kind: 'create', description: 'Serviço', eventDate: '2026-12-09', reviewedIds: [],
  classification: { category_id: 'expense', supplier_id: null, center_id: null, subcategory_id: null },
};
let request = '';
let answer = '{"candidato":0,"categoria":0}';
let prisma: typeof import('@/infra/database/prisma').default;
let actions: typeof import('./open-finance');
let db: PGlite;
let server: PGLiteSocketServer;

beforeAll(async () => {
  db = new PGlite();
  server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
  const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema.prisma', '--script'], {
    encoding: 'utf8', timeout: 60_000, env: { ...process.env, DATABASE_URL: 'postgresql://build:build@127.0.0.1:5432/build' },
  });
  await db.exec(sql);
  await server.start();
  state.url = 'postgresql://postgres@' + server.getServerConn() + '/postgres?sslmode=disable';
  prisma = (await import('@/infra/database/prisma')).default;
  actions = await import('./open-finance');
  await prisma.company.createMany({ data: ['a', 'b'].map(id => ({ id, name: id, slug: id })) });
  await prisma.user.create({ data: {
    id: 'user', company_id: 'a', name: 'Teste', role: 'ADMIN', email: 'teste@test.local',
    birth_date: new Date('1990-01-01'), gender: 'OTHER', password: 'test',
  } });
  await prisma.openFinanceConnection.create({ data: { id: 'connection', company_id: 'a', account_id: accountId, item_id: itemId, profile: 'PF' } });
  await prisma.financialInstitution.createMany({ data: [
    { id: 'bank', name: 'Banco', company_id: 'a' }, { id: 'other', name: 'Banco', company_id: 'b' },
  ] });
  await prisma.category.createMany({ data: [
    { id: 'expense', name: 'Energia', type: 'EXPENSE', company_id: 'a' },
    { id: 'income', name: 'Aluguel', type: 'INCOME', company_id: 'a' },
    { id: 'foreign', name: 'Energia', type: 'EXPENSE', company_id: 'b' },
  ] });
  const base = { company_id: 'a', financial_institution_id: 'bank', description: 'Energia Teste Privado', amount: 123.45,
    category_id: 'expense', event_date: new Date(date), effective_date: new Date('2026-12-09') };
  await prisma.transaction.createMany({ data: [
    { ...base, id: 'pending' }, { ...base, id: 'other-type', category_id: 'income' },
    { ...base, id: 'outside', effective_date: new Date('2026-12-02') },
    { ...base, id: 'excluded', deleted_at: new Date() },
    { ...base, id: 'completed', status: 'COMPLETED', amount: 80, category_id: 'income' },
    { ...base, id: 'hidden', company_id: 'b', financial_institution_id: 'other', category_id: 'foreign' },
  ] });
  for (const env of ['PLUGGY_CLIENT_ID', 'PLUGGY_CLIENT_SECRET', 'PLUGGY_OAUTH_REDIRECT_URL']) vi.stubEnv(env, 'test');
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/auth') return Response.json({ apiKey: 'test' });
    if (pathname.startsWith('/items/')) return Response.json({
      id: itemId, clientUserId: 'connection', executionStatus: 'SUCCESS',
      connector: { id: 1, name: 'Banco', type: 'PERSONAL_BANK', country: 'BR', isOpenFinance: true, products: ['ACCOUNTS', 'TRANSACTIONS'] },
    });
    if (pathname === '/v2/transactions' && searchParams.get('after') === 'pagina2') return Response.json({
      next: null, results: [ref, second, third].map(m => ({
        id: m.movementId, date, accountId, amount: Math.abs(m.amount), type: m.amount > 0 ? 'CREDIT' : 'DEBIT',
        description: 'PIX Energia Teste Privado 12345678900', status: 'POSTED',
      })),
    });
    if (pathname === '/chat/completions') {
      request = String(init.body);
      const chunk = { choices: [{ delta: { content: answer }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10 } };
      return new Response('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n');
    }
    throw new Error('Chamada imprevista');
  });
}, 60_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await prisma?.$disconnect();
  await server?.stop();
  await db?.close();
}, 30_000);

it('compara a página da conta e filtra empresa, natureza, exclusão e data', async () => {
  const result = await actions.getOpenFinanceStatementAction(period);
  expect(result).toMatchObject({ ok: true, data: { institutions: [{ id: 'bank' }], movements: [
    { matches: [{ id: 'pending' }] }, { matches: [] }, { matches: [{ id: 'completed' }] },
  ] } });
  expect(await actions.reviewOpenFinanceMovementAction({ ...ref, institutionId: 'other' })).toMatchObject({ ok: false });
  expect(await actions.reviewOpenFinanceMovementAction({ ...ref, amount: 900 })).toMatchObject({ ok: false });
  expect(await actions.confirmOpenFinanceMovementAction(ref, create)).toMatchObject({ ok: false, status: 409 });
});

it('respeita a ativação, restringe o conteúdo da IA, contabiliza uso e valida índices', async () => {
  expect(await actions.reviewOpenFinanceMovementAction(ref)).toMatchObject({ ok: true, data: { ai: false } });
  expect(request).toBe('');
  await prisma.aiSettings.create({ data: { company_id: 'a', enabled: true, terms_version: AI_TERMS_VERSION } });
  expect(await actions.reviewOpenFinanceMovementAction(ref)).toMatchObject({
    ok: true, data: { ai: true, suggestedId: 'pending', classification: { category_id: 'expense' } },
  });
  expect(request).toContain('energia');
  expect(request).not.toMatch(/privado|12345678900|pending|01111111/i);
  expect(await prisma.aiUsageDaily.findFirst()).toMatchObject({ company_id: 'a', messages: 1, output_tokens: 10 });
  answer = '{"candidato":999,"categoria":999}';
  expect(await actions.reviewOpenFinanceMovementAction(ref)).toMatchObject({ ok: true, data: { ai: false, suggestedId: null } });
  await prisma.aiSettings.update({ where: { company_id: 'a' }, data: { enabled: false } });
});

it('impede troca de categoria e duplicação, inclusive na corrida de criação', async () => {
  for (const category_id of ['foreign', 'income']) {
    expect(await actions.confirmOpenFinanceMovementAction(second, {
      ...create, classification: { ...create.classification, category_id },
    })).toMatchObject({ ok: false });
  }
  const results = await Promise.all([1, 2].map(() => actions.confirmOpenFinanceMovementAction(second, create)));
  expect(results.filter(result => result.ok)).toHaveLength(1);
  const rows = await prisma.transaction.findMany({ where: { open_finance_movement_id: second.movementId } });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ company_id: 'a', status: 'COMPLETED', effective_date: new Date(date), event_date: new Date(create.eventDate) });
  expect(Number(rows[0].amount)).toBe(120);
});

it.each([[ref, 'pending', date], [third, 'completed', '2026-12-09']] as const)('vincula sem duplicar e só efetiva pendências (%s)', async (movement, id, effective) => {
  const count = await prisma.transaction.count();
  const version = (await prisma.transaction.findUniqueOrThrow({ where: { id } })).updated_at.toISOString();
  const link = { kind: 'link', transactionId: id, version };
  expect(await actions.confirmOpenFinanceMovementAction(movement, { ...link, version: new Date(0).toISOString() })).toMatchObject({ ok: false });
  expect(await actions.confirmOpenFinanceMovementAction(movement, link)).toMatchObject({ ok: true });
  expect(await actions.confirmOpenFinanceMovementAction(movement, create)).toMatchObject({ ok: false, status: 409 });
  expect(await prisma.transaction.findUnique({ where: { id } })).toMatchObject({
    open_finance_movement_id: movement.movementId, status: 'COMPLETED', effective_date: new Date(effective),
  });
  expect(await prisma.transaction.count()).toBe(count);
});

it('desconectar solta os vínculos só da própria empresa e mantém os lançamentos', async () => {
  // Com conta ligada, o modo não muda; a escolha de uma empresa não afeta a outra.
  expect(await actions.getOpenFinanceSettingsAction()).toMatchObject({ ok: true, data: { enabled: true, source: 'bank', connected: true } });
  expect(await actions.saveOpenFinanceSourceAction('meu-pluggy')).toMatchObject({ ok: false, status: 409 });
  const { PrismaOpenFinanceRepository } = await import('@/infra/repositories/prisma-open-finance-repository');
  const repository = new PrismaOpenFinanceRepository();
  await prisma.transaction.update({ where: { id: 'hidden' }, data: { open_finance_movement_id: second.movementId } });
  const before = await prisma.transaction.count({ where: { company_id: 'a' } });
  const connection = await repository.find('a');
  expect(await repository.remove({ ...connection!, item_id: null })).toBe(false);
  expect(await prisma.transaction.count({ where: { company_id: 'a', open_finance_movement_id: { not: null } } })).toBeGreaterThan(0);
  expect(await repository.remove(connection!)).toBe(true);
  expect(await repository.find('a')).toBeNull();
  expect(await prisma.transaction.count({ where: { company_id: 'a', open_finance_movement_id: { not: null } } })).toBe(0);
  expect(await prisma.transaction.count({ where: { company_id: 'a' } })).toBe(before);
  expect(await prisma.transaction.findUnique({ where: { id: 'hidden' } })).toMatchObject({ open_finance_movement_id: second.movementId });
  expect(await actions.saveOpenFinanceSourceAction('outro')).toMatchObject({ ok: false });
  expect(await actions.saveOpenFinanceSourceAction('meu-pluggy')).toMatchObject({ ok: true, data: { source: 'meu-pluggy', connected: false } });
  expect(await actions.getOpenFinanceSettingsAction()).toMatchObject({ ok: true, data: { source: 'meu-pluggy' } });
  expect(await repository.getSource('b')).toBe('bank');
});
