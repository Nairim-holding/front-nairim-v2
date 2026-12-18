import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { occupancyDate } from '@/shared/utils/property-occupancy';
import { AI_TERMS_VERSION } from '@/shared/data/ai-chat-terms';

const state = vi.hoisted(() => ({ url: '', user: 'root', company: 'a', master: 'ab'.repeat(32) }));
vi.mock('@prisma/adapter-pg', async original => {
  const actual = await original<typeof import('@prisma/adapter-pg')>();
  return { ...actual, PrismaPg: class extends actual.PrismaPg {
    constructor(config: { connectionString: string }) { super({ ...config, max: 1 }); }
  } };
});
vi.mock('@/infra/config/env', () => ({
  env: {
    get DATABASE_URL() { return state.url; },
    get AI_KEYS_ENCRYPTION_KEY() { return state.master; },
    DEEPSEEK_API_KEY: 'env-test-key', DEEPSEEK_MODEL: 'deepseek-flash', DEEPSEEK_BASE_URL: 'https://llm.invalid',
    AI_CACHE_KEY_SECRET: 'test',
  },
  isAiChatConfigured: () => true,
}));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: 'test' }) }), headers: async () => new Headers(),
}));
vi.mock('@/infra/auth/jwt-service', () => ({
  jwtService: { verify: () => ({ id: state.user, company_id: state.company, name: 'Teste', email: 'teste@test.local', role: 'DEFAULT', iat: 1, exp: 9999999999 }) },
}));

let db: PGlite;
let server: PGLiteSocketServer;
let prisma: typeof import('@/infra/database/prisma').default;
let actions: typeof import('./ai-models');
const profile = { model: 'deepseek-v4-pro', label: 'Análise', apiKey: 'sk-test-only-example' };
const api = vi.fn(async (url: string, init: RequestInit) => {
  const path = new URL(url).pathname;
  if (path === '/models') return Response.json({ data: [{ id: profile.model }] });
  if (path === '/user/balance') return Response.json({
    is_available: true, balance_infos: [
      { currency: 'USD', total_balance: '2.5', granted_balance: '0.50', topped_up_balance: '2' },
      { currency: 'CNY', total_balance: '3.00', granted_balance: '0', topped_up_balance: '3.00' },
    ],
  });
  if (path === '/chat/completions' && init.body) {
    const chunk = { choices: [{ delta: { content: '{"candidato":null,"categoria":0}' }, finish_reason: 'stop' }] };
    return new Response('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n');
  }
  throw new Error('Chamada inesperada');
});

beforeAll(async () => {
  db = new PGlite();
  server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
  const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema.prisma', '--script'], {
    encoding: 'utf8', timeout: 60_000, env: { ...process.env, DATABASE_URL: 'postgresql://build:build@127.0.0.1:5432/build' },
  });
  await db.exec(sql.replaceAll('AuditLogOutbox', 'AuditLog'));
  // No banco em memória, recria as tabelas pela migration real e testa seus gatilhos.
  await db.exec('DROP TABLE "AiModelPreference", "AiModelProfile"');
  for (const migration of ['20260908000000_restore_audit_trail', '20260911000000_move_logs_to_mongodb',
    '20261007000000_complete_audit_coverage', '20261218010000_ai_model_profiles']) {
    await db.exec(readFileSync('prisma/migrations/' + migration + '/migration.sql', 'utf8'));
  }
  await server.start();
  state.url = 'postgresql://postgres@' + server.getServerConn() + '/postgres?sslmode=disable';
  prisma = (await import('@/infra/database/prisma')).default;
  actions = await import('./ai-models');
  await prisma.company.createMany({ data: ['a', 'b'].map(id => ({ id, name: id, slug: id })) });
  await prisma.userGroup.create({ data: { id: 'group', company_id: 'a', description: 'Leitores' } });
  await prisma.userGroupPermission.createMany({ data: ['settings', 'ai-assistant'].map(resource => ({
    resource, company_id: 'a', user_group_id: 'group', can_view: true,
  })) });
  for (const role of ['SUPER_ADMIN', 'ADMIN', 'DEFAULT'] as const) {
    const id = role === 'SUPER_ADMIN' ? 'root' : role;
    await prisma.user.create({ data: { id, company_id: 'a', name: id, role, email: id + '@test.local',
      user_group_id: role === 'DEFAULT' ? 'group' : null, birth_date: new Date('1990-01-01'), gender: 'OTHER', password: 'test' } });
  }
  await prisma.aiSettings.create({ data: { company_id: 'a', enabled: true, terms_version: AI_TERMS_VERSION } });
  await prisma.aiUsageDaily.createMany({ data: ['a', 'b'].map(company_id => ({
    company_id, user_id: 'root', day: occupancyDate(), cache_hit_tokens: 20, cache_miss_tokens: 40, output_tokens: 7,
    cost_micros: company_id === 'a' ? 12 : 999999,
  })) });
}, 90_000);

beforeEach(() => {
  state.company = 'a';
  state.user = 'root';
  state.master = 'ab'.repeat(32);
  api.mockClear();
  vi.stubGlobal('fetch', api);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma?.$disconnect();
  await server?.stop();
  await db?.close();
}, 30_000);

it.each(['DEFAULT', 'ADMIN'])('oculta consumo e impede a gestão por %s', async user => {
  state.user = user;
  const result = await actions.getAiModelsAction();
  expect(result).toMatchObject({ ok: true, data: { currentId: 'env', admin: null } });
  expect(JSON.stringify(result)).not.toMatch(/env-test-key|costMicros|api_key/);
  expect(await actions.getDeepSeekBalanceAction('env')).toMatchObject({ status: 403 });
  expect(await actions.registerAiModelAction(profile)).toMatchObject({ status: 403 });
  expect(await actions.removeAiModelAction('env')).toMatchObject({ status: 403 });
  expect(api).not.toHaveBeenCalled();
});

it('consulta consumo da empresa e saldo da conta, sem converter CNY usando tarifa em USD', async () => {
  expect(await actions.getAiModelsAction()).toMatchObject({
    data: { admin: { usage: { today: { hits: 20, misses: 40, output: 7 }, month: { costMicros: 12 }, total: { costMicros: 12 } } } },
  });
  expect(await actions.getDeepSeekBalanceAction('env')).toMatchObject({ data: { balances: [
    { total: 2.5, capacity: { input: expect.any(Number) } }, { total: 3, capacity: null },
  ] } });
  expect(api.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer env-test-key' });
});

it('valida e cifra o cadastro, aplica a escolha ao extrato e restaura o padrão ao remover', async () => {
  expect(await actions.registerAiModelAction(profile)).toMatchObject({ ok: true });
  const row = await prisma.aiModelProfile.findFirstOrThrow();
  expect(row.encrypted_api_key).toMatch(/^v1\./);
  expect(row.encrypted_api_key).not.toContain(profile.apiKey);
  const audit = await prisma.auditLogOutbox.findFirstOrThrow({ where: { table_name: 'AiModelProfile' } });
  expect(audit.new_values).not.toHaveProperty('encrypted_api_key');
  const result = await actions.getAiModelsAction();
  expect(JSON.stringify(result)).not.toMatch(/encrypted_api_key|sk-test|env-test-key/);
  expect(await actions.getDeepSeekBalanceAction(row.id)).toMatchObject({ ok: true });
  state.company = 'b';
  expect(await actions.chooseAiModelAction(row.id)).toMatchObject({ status: 404 });
  expect(await actions.getDeepSeekBalanceAction(row.id)).toMatchObject({ status: 404 });
  expect(await actions.removeAiModelAction(row.id)).toMatchObject({ status: 404 });
  state.company = 'a';
  state.user = 'DEFAULT';
  expect(await actions.chooseAiModelAction(row.id)).toMatchObject({ ok: true });
  expect(await actions.getAiModelsAction()).toMatchObject({ data: { currentId: row.id, admin: null } });
  const { openFinanceAdvisor } = await import('@/infra/ai/open-finance-advisor');
  const advise = openFinanceAdvisor('a', state.user, true);
  await advise({ natureza: 'despesa', sinais: [], candidatos: [], categorias: [{ sinais: [], similaridade: 0, historico: 0 }] });
  const call = api.mock.calls.at(-1)![1];
  expect(call.headers).toMatchObject({ Authorization: 'Bearer ' + profile.apiKey });
  expect(JSON.parse(String(call.body)).model).toBe(profile.model);
  state.user = 'root';
  expect(await actions.getAiModelsAction()).toMatchObject({ data: { currentId: 'env' } });
  expect(await actions.removeAiModelAction(row.id)).toMatchObject({ ok: true });
  state.user = 'DEFAULT';
  expect(await actions.getAiModelsAction()).toMatchObject({ data: { currentId: 'env' } });
});

it('recusa credencial sem chave mestra e não expõe falhas do provedor', async () => {
  state.master = '';
  expect(await actions.registerAiModelAction(profile)).toMatchObject({ status: 400 });
  expect(api).not.toHaveBeenCalled();
  api.mockResolvedValueOnce(new Response(profile.apiKey, { status: 401 }));
  const result = await actions.getDeepSeekBalanceAction('env');
  expect(result.ok).toBe(false);
  expect(JSON.stringify(result)).not.toContain(profile.apiKey);
  expect(await actions.registerAiModelAction({ ...profile, apiKey: undefined })).toMatchObject({ ok: true });
  expect((await prisma.aiModelProfile.findFirstOrThrow()).encrypted_api_key).toBeNull();
  expect(await actions.chooseAiModelAction('env')).toMatchObject({ ok: true });
});
