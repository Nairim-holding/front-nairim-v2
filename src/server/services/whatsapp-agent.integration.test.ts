/**
 * Agente do WhatsApp de ponta a ponta: ações da tela, webhook e resposta, com
 * banco real em memória (PGlite), a migration do repositório, e Evolution e
 * DeepSeek simuladas. Duas empresas com o mesmo inquilino e valores diferentes.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const state = vi.hoisted(() => ({
  url: '', user: 'admin-a', company: 'a', configured: true, db: null as unknown, background: [] as Promise<void>[],
}));
vi.mock('@prisma/adapter-pg', async (original) => {
  const actual = await original<typeof import('@prisma/adapter-pg')>();
  return { ...actual, PrismaPg: class extends actual.PrismaPg { constructor(config: { connectionString: string }) { super({ ...config, max: 1 }); } } };
});
vi.mock('@/infra/config/env', () => ({
  env: {
    get DATABASE_URL() { return state.url; },
    NODE_ENV: 'test', BASE_URL: 'https://nairim.test',
    DEEPSEEK_API_KEY: 'chave-de-teste', DEEPSEEK_BASE_URL: 'https://llm.invalid', DEEPSEEK_MODEL: 'deepseek-flash', AI_CACHE_KEY_SECRET: 'segredo',
    EVOLUTION_API_URL: 'http://evolution.invalid', EVOLUTION_API_KEY: 'chave-global', WHATSAPP_WEBHOOK_BASE_URL: 'http://app.invalid',
  },
  isAiChatConfigured: () => true,
  isWhatsappAgentConfigured: () => state.configured,
}));
vi.mock('@/infra/ai/ai-readonly-prisma', () => ({ getAiReadonlyPrisma: () => state.db }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'token' }) }), headers: async () => new Headers() }));
vi.mock('next/server', () => ({ after: (task: () => Promise<void>) => { state.background.push(task()); } }));
vi.mock('@/infra/auth/jwt-service', () => ({
  jwtService: { verify: () => ({ id: state.user, company_id: state.company, name: 'Teste', email: 'teste@test.local', role: 'DEFAULT', iat: 1, exp: 9_999_999_999 }) },
}));

let db: PGlite;
let server: PGLiteSocketServer;
let prisma: typeof import('@/infra/database/prisma').default;
let actions: typeof import('@/server/actions/whatsapp-agent');
let route: typeof import('@/app/api/whatsapp/webhook/[instance]/route');
let agent: typeof import('./whatsapp-agent');
let guard: typeof import('@/infra/ai/usage-guard');

// ─── Serviços simulados ──────────────────────────────────────────────────────

const ADMIN = '5514911110000';
const ANA = '5514933330000';
const evolution = {
  /** instância → estado e segredo recebido na criação. */
  instances: new Map<string, { state: string; owner: string | null; authorization: string }>(),
  sent: [] as { instance: string; number: string; text: string }[],
  down: false,
  version: '2.3.7-nairim',
};
const llm: string[] = [];

function fakeEvolution(path: string, method: string, body: Record<string, unknown>): Response {
  if (evolution.down) return Response.json({}, { status: 503 });
  if (path === '/') return Response.json({ version: evolution.version });
  const [, group, action, name = ''] = path.split('?')[0].split('/');
  const instance = evolution.instances.get(name);
  if (`${group}/${action}` === 'instance/create') {
    const webhook = body.webhook as { headers: { authorization: string }; url: string };
    expect(webhook.url).toBe(`http://app.invalid/api/whatsapp/webhook/${body.instanceName}`);
    evolution.instances.set(String(body.instanceName), { state: 'close', owner: null, authorization: webhook.headers.authorization });
    return Response.json({}, { status: 201 });
  }
  if (action === 'fetchInstances') {
    const found = evolution.instances.get(new URLSearchParams(path.split('?')[1]).get('instanceName')!);
    return Response.json(found ? [{ ownerJid: found.owner && `${found.owner}@s.whatsapp.net` }] : []);
  }
  if (!instance) return Response.json({}, { status: 404 });
  if (action === 'connectionState') return Response.json({ instance: { state: instance.state } });
  if (action === 'connect') {
    instance.state = 'connecting';
    return Response.json({ base64: 'data:image/png;base64,QR', count: 1 });
  }
  if (action === 'delete' && method === 'DELETE') {
    evolution.instances.delete(name);
    return Response.json({});
  }
  if (action === 'sendText') {
    evolution.sent.push({ instance: name, number: String(body.number), text: String(body.text) });
    return Response.json({}, { status: 201 });
  }
  throw new Error(`Chamada inesperada: ${method} ${path}`);
}

/** Pede a consulta de contratos e, com o resultado, responde citando a referência. */
function fakeLlm(body: string): Response {
  llm.push(body);
  const { messages } = JSON.parse(body) as { messages: { role: string }[] };
  const chunks = messages[messages.length - 1].role !== 'tool'
    ? [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-1', function: { name: 'listar_contratos', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] }]
    : [{ choices: [{ delta: { content: 'Há **1 contrato**, de [INQ-1].' }, finish_reason: 'stop' }], usage: { prompt_cache_miss_tokens: 20, completion_tokens: 10 } }];
  return new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n');
}

const fakeFetch = async (url: string, init: RequestInit = {}) => (url.startsWith('http://evolution.invalid')
  ? fakeEvolution(url.slice('http://evolution.invalid'.length), init.method ?? 'GET', init.body ? JSON.parse(String(init.body)) : {})
  : fakeLlm(String(init.body)));

// ─── Atalhos ─────────────────────────────────────────────────────────────────

const as = (user: string, company = user.endsWith('-b') ? 'b' : 'a') => { state.user = user; state.company = company; };
const jid = (phone: string) => `${phone}@s.whatsapp.net`;
let messageId = 0;

async function hook(instance: string, body: object, authorization = evolution.instances.get(instance)?.authorization) {
  const response = await route.POST(
    new Request('http://app.invalid/x', { method: 'POST', headers: authorization ? { authorization } : {}, body: JSON.stringify(body) }),
    { params: Promise.resolve({ instance }) },
  );
  await Promise.all(state.background.splice(0));
  return response.status;
}

/** Mensagem que a pessoa mandou para ela mesma. */
const note = (phone: string, text: string | null, key: object = {}, data: object = {}) => ({
  event: 'messages.upsert',
  data: {
    key: { remoteJid: jid(phone), fromMe: true, noteToSelf: true, id: `MSG${++messageId}`, ...key },
    message: text === null ? { audioMessage: { seconds: 2 } } : { conversation: text },
    messageTimestamp: Math.floor(Date.now() / 1000),
    ...data,
  },
});
/** Envia uma mensagem e devolve só o que o agente respondeu a ela. */
async function say(instance: string, text: string | null, key: object = {}, data: object = {}) {
  const before = evolution.sent.length;
  expect(await hook(instance, note(evolution.instances.get(instance)!.owner!, text, key, data))).toBe(204);
  return evolution.sent.slice(before);
}

/** A pessoa lê o QR Code na própria sessão. Devolve a instância e o que ela recebeu ao conectar. */
async function connect(user: string, phone: string) {
  as(user);
  expect(await actions.connectWhatsappAction(true)).toMatchObject({ ok: true });
  const { instance_name: instance } = await prisma.whatsappConnection.findFirstOrThrow({ where: { user_id: user } });
  Object.assign(evolution.instances.get(instance)!, { state: 'open', owner: phone });
  const before = evolution.sent.length;
  expect(await hook(instance, { event: 'connection.update', data: { state: 'open', wuid: jid(phone) } })).toBe(204);
  return { instance, welcome: evolution.sent.slice(before) };
}

beforeAll(async () => {
  db = new PGlite();
  server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
  const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema.prisma', '--script'], {
    encoding: 'utf8', timeout: 60_000, env: { ...process.env, DATABASE_URL: 'postgresql://build:build@127.0.0.1:5432/build' },
  });
  await db.exec(sql.replaceAll('AuditLogOutbox', 'AuditLog'));
  // Recria as tabelas pela migration de verdade, com os gatilhos de auditoria.
  await db.exec('DROP TABLE "WhatsappConnection"');
  for (const migration of ['20260908000000_restore_audit_trail', '20260911000000_move_logs_to_mongodb', '20261007000000_complete_audit_coverage', '20261222000000_whatsapp_agent']) {
    await db.exec(readFileSync(`prisma/migrations/${migration}/migration.sql`, 'utf8'));
  }
  await server.start();
  state.url = `postgresql://postgres@${server.getServerConn()}/postgres?sslmode=disable`;
  prisma = (await import('@/infra/database/prisma')).default;
  state.db = prisma;
  vi.stubGlobal('fetch', fakeFetch);
  [actions, route, agent, guard] = await Promise.all([
    import('@/server/actions/whatsapp-agent'), import('@/app/api/whatsapp/webhook/[instance]/route'), import('./whatsapp-agent'), import('@/infra/ai/usage-guard'),
  ]);

  const day = (offset: number) => new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000 + offset * 86_400_000);
  for (const company of ['a', 'b'] as const) {
    const id = (name: string) => `${name}-${company}`;
    await prisma.company.create({ data: { id: company, name: `Empresa ${company.toUpperCase()}`, slug: `empresa-${company}` } });
    await prisma.userGroup.create({ data: { id: id('group'), company_id: company, description: 'Leitores' } });
    for (const resource of ['ai-assistant', 'leases']) {
      await prisma.userGroupPermission.create({ data: { resource, company_id: company, user_group_id: id('group'), can_view: true } });
    }
    for (const [name, role, group] of [['admin', 'ADMIN', null], ['ana', 'DEFAULT', id('group')], ['sem', 'DEFAULT', null]] as const) {
      await prisma.user.create({ data: {
        id: id(name), company_id: company, name: `${name === 'ana' ? 'Ana Souza' : name}`, role, email: `${id(name)}@test.local`, user_group_id: group,
        birth_date: new Date('1990-01-01'), gender: 'OTHER', password: 'x',
      } });
    }
    await prisma.aiSettings.create({ data: { company_id: company, enabled: true, terms_version: 'x' } });
    await prisma.propertyType.create({ data: { id: id('type'), company_id: company, description: 'Casa' } });
    await prisma.owner.create({ data: { id: id('owner'), company_id: company, name: 'Dono', internal_code: '1' } });
    await prisma.tenant.create({ data: { id: id('tenant'), company_id: company, name: 'Joao Inquilino', internal_code: '1' } });
    await prisma.property.create({ data: {
      id: id('property'), company_id: company, owner_id: id('owner'), type_id: id('type'), title: 'Casa Jardim', bedrooms: 1, bathrooms: 1,
      half_bathrooms: 0, garage_spaces: 0, area_total: 1, area_built: 1, frontage: 1, furnished: false, tax_registration: '1',
    } });
    await prisma.lease.create({ data: {
      id: id('lease'), company_id: company, property_id: id('property'), type_id: id('type'), owner_id: id('owner'), tenant_id: id('tenant'),
      contract_number: `${company}-001`, start_date: day(-300), end_date: day(20), rent_amount: company === 'a' ? 2600 : 9777, rent_due_day: 5,
    } });
  }
}, 90_000);

beforeEach(() => {
  as('admin-a');
  state.configured = true;
  evolution.down = false;
  evolution.version = '2.3.7-nairim';
  evolution.sent.length = 0;
  llm.length = 0;
  agent.resetWhatsappAgent();
  guard.resetChatSlots();
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma?.$disconnect();
  await server?.stop();
  await db?.close();
}, 30_000);

let ana = '';

describe('conexão do próprio número', () => {
  it('fica invisível sem configuração ou sem permissão', async () => {
    state.configured = false;
    expect(await actions.getWhatsappStatusAction()).toEqual({ ok: true, data: { visible: false, connected: false } });
    expect(await actions.getWhatsappPanelAction()).toMatchObject({ ok: false, status: 403 });
    expect(await hook('qualquer', {})).toBe(404);
    state.configured = true;
    as('ana-a');
    expect(await actions.getWhatsappStatusAction()).toMatchObject({ data: { visible: true, connected: false } });
    as('sem-a');
    expect(await actions.getWhatsappStatusAction()).toMatchObject({ data: { visible: false } });
    expect(await actions.getWhatsappPanelAction()).toMatchObject({ ok: false, status: 403 });
    expect(await actions.connectWhatsappAction(true)).toMatchObject({ ok: false, status: 403 });
  });

  it('não conecta ninguém sem o aceite nem em uma Evolution que lê as outras conversas', async () => {
    as('ana-a');
    expect(await actions.connectWhatsappAction(false)).toMatchObject({ ok: false });
    evolution.version = '2.3.7';
    expect(await actions.connectWhatsappAction(true)).toMatchObject({ ok: false, error: expect.stringContaining('não respondeu') });
    expect(evolution.instances.size).toBe(0);
    expect(await prisma.whatsappConnection.count()).toBe(0);
  });

  it('mostra o QR Code só a quem está conectando e dá boas-vindas uma única vez', async () => {
    as('ana-a');
    expect(await actions.connectWhatsappAction(true)).toMatchObject({ ok: true });
    expect(await actions.getWhatsappPanelAction()).toMatchObject({ data: { status: 'pairing', qrCode: 'data:image/png;base64,QR', phone: null } });
    as('admin-a');
    expect(await actions.getWhatsappPanelAction()).toMatchObject({ data: { status: 'none', qrCode: null, others: [] } });

    // Gerar outro QR troca a instância e apaga a anterior.
    const connected = await connect('ana-a', ANA);
    ana = connected.instance;
    expect([...evolution.instances.keys()]).toEqual([ana]);
    expect(connected.welcome).toMatchObject([{ number: jid(ANA), text: expect.stringMatching(/^\*Nairim\*\nPronto, Ana! .*Empresa A/) }]);
    // Reconexão e painel aberto não repetem a mensagem.
    evolution.sent.length = 0;
    await hook(ana, { event: 'connection.update', data: { state: 'open', wuid: jid(ANA) } });
    expect(await actions.getWhatsappPanelAction()).toMatchObject({ data: { status: 'connected', phone: ANA, others: [] } });
    expect(await actions.getWhatsappStatusAction()).toMatchObject({ data: { visible: true, connected: true } });
    expect(evolution.sent).toEqual([]);
    as('admin-a');
    expect(await actions.getWhatsappPanelAction()).toMatchObject({ data: { status: 'none', others: [{ userId: 'ana-a', name: 'Ana Souza', phone: ANA, connected: true }] } });
    expect((await prisma.auditLogOutbox.findMany({ where: { table_name: 'WhatsappConnection' } })).some((log) => log.user_id === 'ana-a')).toBe(true);
  });

  it('o painel conclui a conexão se o aviso da Evolution se perder', async () => {
    as('admin-a');
    await actions.connectWhatsappAction(true);
    const { instance_name: instance } = await prisma.whatsappConnection.findFirstOrThrow({ where: { user_id: 'admin-a' } });
    Object.assign(evolution.instances.get(instance)!, { state: 'open', owner: ADMIN });
    expect(await actions.getWhatsappPanelAction()).toMatchObject({ data: { status: 'connected', phone: ADMIN } });
    expect(evolution.sent).toMatchObject([{ instance, number: jid(ADMIN) }]);
  });

  it('avisa quando a Evolution está fora do ar, sem perder o número', async () => {
    as('ana-a');
    evolution.down = true;
    expect(await actions.getWhatsappPanelAction()).toMatchObject({ ok: true, data: { status: 'unavailable', phone: ANA } });
    expect(await actions.disconnectWhatsappAction()).toMatchObject({ ok: false, error: expect.stringContaining('não respondeu') });
    expect(await prisma.whatsappConnection.count({ where: { user_id: 'ana-a' } })).toBe(1);
  });
});

describe('o que o agente ignora', () => {
  it('recusa webhook sem o segredo da própria instância', async () => {
    const { instance_name: other } = await prisma.whatsappConnection.findFirstOrThrow({ where: { user_id: 'admin-a' } });
    const body = note(ANA, 'oi');
    expect(await hook(ana, body, '')).toBe(401);
    expect(await hook(ana, body, evolution.instances.get(other)!.authorization)).toBe(401);
    expect(await hook(ana, body, 'Bearer chave-global')).toBe(401);
  });

  it('nunca lê mensagem para outra pessoa, nem responde a si mesmo', async () => {
    const question = 'Quais contratos vencem?';
    expect(await say(ana, question, { noteToSelf: false })).toEqual([]);
    expect(await say(ana, question, { noteToSelf: undefined })).toEqual([]);
    expect(await say(ana, question, { fromMe: false })).toEqual([]);
    expect(await say(ana, question, {}, { contextInfo: { isForwarded: true } })).toEqual([]);
    expect(await say(ana, question, {}, { messageTimestamp: Math.floor(Date.now() / 1000) - 3600 })).toEqual([]);
    expect(llm).toEqual([]);
    // Cada resposta do agente, devolvida como mensagem nova, não gera outra.
    const replies = await say(ana, question);
    expect(replies.length).toBeGreaterThan(0);
    const calls = llm.length;
    for (const reply of replies) expect(await say(ana, reply.text)).toEqual([]);
    expect(llm).toHaveLength(calls);
  });
});

describe('perguntas', () => {
  it('responde na própria conversa, com os dados da empresa, e não manda nomes à IA', async () => {
    const replies = await say(ana, 'Quais contratos vencem? CPF 529.982.247-25');
    expect(replies.every((item) => item.number === jid(ANA) && item.text.startsWith('*Nairim*\n'))).toBe(true);
    expect(replies[0].text).toContain('Há *1 contrato*, de Joao Inquilino.');
    expect(replies[0].text).toContain('https://nairim.test/dashboard/');
    expect(replies[0].text).toContain('Removido antes do envio à IA: CPF');
    expect(replies[1].text).toContain('R$ 2.600,00');
    expect(JSON.stringify(replies)).not.toContain('9.777');
    expect(llm.join('')).not.toMatch(/Joao|529\.982|Ana|5514/);
    expect(await prisma.aiUsageDaily.findFirst({ where: { user_id: 'ana-a' } })).toMatchObject({ company_id: 'a', messages: 2 });
  });

  it('continua a mesma conversa, e "nova conversa" começa outra', async () => {
    const count = () => prisma.aiConversation.count({ where: { user_id: 'ana-a' } });
    await say(ana, 'E o próximo?');
    expect(await count()).toBe(1);
    expect(await say(ana, 'Nova conversa')).toMatchObject([{ text: expect.stringContaining('nova conversa') }]);
    await say(ana, 'Quais contratos vencem?');
    expect(await count()).toBe(2);
    // Conversa apagada na tela não quebra a próxima pergunta.
    await prisma.aiConversation.deleteMany({ where: { user_id: 'ana-a' } });
    expect((await say(ana, 'Quais contratos vencem?'))[0].text).toContain('1 contrato');
  });

  it('ignora entrega repetida e responde em ordem a mensagens seguidas', async () => {
    const same = note(ANA, 'Quais contratos vencem?');
    await hook(ana, same);
    const answered = evolution.sent.length;
    await hook(ana, same);
    expect(evolution.sent).toHaveLength(answered);

    const send = (text: string) => route.POST(
      new Request('http://app.invalid/x', { method: 'POST', headers: { authorization: evolution.instances.get(ana)!.authorization }, body: JSON.stringify(note(ANA, text)) }),
      { params: Promise.resolve({ instance: ana }) },
    );
    evolution.sent.length = 0;
    await Promise.all([send('Quais contratos vencem?'), send('Quais contratos vencem agora?')]);
    await Promise.all(state.background.splice(0));
    expect(evolution.sent.filter((item) => item.text.includes('1 contrato'))).toHaveLength(2);
    expect(evolution.sent.some((item) => item.text.includes('Aguarde'))).toBe(false);
  });

  it('explica áudio, ajuda e cota sem chamar a IA', async () => {
    expect(await say(ana, null)).toMatchObject([{ text: expect.stringContaining('só entendo mensagens de texto') }]);
    expect(await say(ana, 'ajuda')).toMatchObject([{ text: expect.stringContaining('Não cadastro, altero nem excluo nada') }]);
    await prisma.aiSettings.updateMany({ where: { company_id: 'a' }, data: { daily_messages_per_user: 1 } });
    expect(await say(ana, 'Quais contratos vencem?')).toMatchObject([{ text: expect.stringMatching(/limite de 1 perguntas.*Libera em/) }]);
    await prisma.aiSettings.updateMany({ where: { company_id: 'a' }, data: { daily_messages_per_user: 40 } });
    expect(llm).toEqual([]);
  });

  it('para na hora quando a permissão ou a conta é retirada', async () => {
    await prisma.userGroupPermission.updateMany({ where: { company_id: 'a', resource: 'ai-assistant' }, data: { can_view: false } });
    expect(await say(ana, 'Quais contratos vencem?')).toMatchObject([{ text: expect.stringContaining('não tem acesso ao assistente') }]);
    await prisma.userGroupPermission.updateMany({ where: { company_id: 'a', resource: 'ai-assistant' }, data: { can_view: true } });
    await prisma.user.update({ where: { id: 'ana-a' }, data: { is_active: false } });
    expect(await say(ana, 'Quais contratos vencem?')).toMatchObject([{ text: expect.stringContaining('não está liberado') }]);
    await prisma.user.update({ where: { id: 'ana-a' }, data: { is_active: true } });
    await prisma.aiSettings.updateMany({ where: { company_id: 'a' }, data: { enabled: false } });
    expect(await say(ana, 'Quais contratos vencem?')).toMatchObject([{ text: expect.stringContaining('não está habilitado') }]);
    await prisma.aiSettings.updateMany({ where: { company_id: 'a' }, data: { enabled: true } });
    expect(llm).toEqual([]);
  });
});

describe('trocar e desconectar', () => {
  it('um telefone responde por uma conexão só: vale a última, mesmo em outra empresa', async () => {
    const { instance: other } = await connect('ana-b', ANA);
    expect(evolution.instances.has(ana)).toBe(false);
    expect(await prisma.whatsappConnection.count({ where: { phone: ANA } })).toBe(1);
    const text = (await say(other, 'Quais contratos vencem?')).map((item) => item.text).join('\n');
    expect(text).toContain('R$ 9.777,00');
    expect(text).not.toContain('2.600');
    ({ instance: ana } = await connect('ana-a', ANA));
    expect(evolution.instances.has(other)).toBe(false);
  });

  it('cada um desconecta o próprio número e só o administrador o de outra pessoa da empresa', async () => {
    as('ana-a');
    expect(await actions.disconnectWhatsappAction('admin-a')).toMatchObject({ ok: false, status: 403 });
    as('admin-b');
    expect(await actions.disconnectWhatsappAction('ana-a')).toMatchObject({ ok: false, status: 404 });
    expect(evolution.instances.has(ana)).toBe(true);

    evolution.instances.get(ana)!.state = 'close';
    await hook(ana, { event: 'connection.update', data: { state: 'close', statusReason: 401 } });
    as('ana-a');
    expect(await actions.getWhatsappPanelAction()).toMatchObject({ data: { status: 'disconnected', phone: ANA } });
    const { authorization } = evolution.instances.get(ana)!;
    as('admin-a');
    expect(await actions.disconnectWhatsappAction('ana-a')).toMatchObject({ ok: true });
    expect(evolution.instances.has(ana)).toBe(false);
    expect(await hook(ana, note(ANA, 'oi'), authorization)).toBe(404);
    // Perder a permissão não impede ninguém de tirar o próprio número.
    state.configured = false;
    expect(await actions.disconnectWhatsappAction()).toMatchObject({ ok: true });
    expect(await prisma.whatsappConnection.count()).toBe(0);
    expect(evolution.instances.size).toBe(0);
  });
});
