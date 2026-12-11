/**
 * Avaliação do assistente com o MODELO REAL (DeepSeek), sobre dados sintéticos
 * em PGlite — nada do banco de nenhum cliente é enviado ao provedor.
 *
 * Não roda no CI (gasta centavos e depende de rede). Para rodar:
 *   AI_EVAL=1 DEEPSEEK_API_KEY=... npx vitest run src/infra/ai/ai-chat.eval.test.ts
 *
 * Reproduz as perguntas da diretoria (média de receitas, imóveis vagos, último
 * imóvel comprado, patrimônio, IPTU e comissão da imobiliária) e confere: a
 * ferramenta certa foi usada, os números da resposta existem nos dados
 * (`grounding: VERIFIED`) e nenhum nome cadastrado foi enviado ao provedor.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const enabled = process.env.AI_EVAL === '1' && !!process.env.DEEPSEEK_API_KEY;
const state = vi.hoisted(() => ({ url: '' }));

vi.mock('@prisma/adapter-pg', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@prisma/adapter-pg')>();
  return { ...actual, PrismaPg: class extends actual.PrismaPg { constructor(config: { connectionString: string }) { super({ ...config, max: 1 }); } } };
});
vi.mock('@/infra/config/env', () => ({ env: { get DATABASE_URL() { return state.url; }, NODE_ENV: 'test' } }));
vi.mock('server-only', () => ({}));

import type { LlmUsage } from '@/core/ai/llm-client';
import type { ChatStore, ConversationState, NewChatMessage } from '@/core/ai/ports';
import type { ChatStreamEvent } from '@/core/ai/types';
import { sendChatMessage, type SendChatMessageDeps } from '@/core/ai/use-cases/send-chat-message';
import { occupancyDate } from '@/shared/utils/property-occupancy';

const today = occupancyDate();
const day = (offset: number) => new Date(today.getTime() + offset * 86_400_000);
const COMPANY = 'eval';

/** Nomes que NÃO podem chegar ao provedor (só referências e valores). */
const PRIVATE = [
  'Edifício Aurora', 'Casa Jacarandá', 'Sobrado Ipê', 'Sala Comercial Cedro', 'Terreno Pinheiro',
  'Imobiliária Horizonte', 'Imobiliária Central', 'Fulano Inquilino', 'Beltrano Dono', 'Avenida Brasil', 'Rua Chile',
];
/** Seis receitas de aluguel, de 20 a 170 dias atrás: cabem em qualquer janela de "últimos 6 meses". */
const INCOME = [32_000, 33_500, 31_000, 34_000, 32_500, 35_000];

let db: PGlite;
let server: PGLiteSocketServer;
let prisma: typeof import('@/infra/database/prisma').default;
let registry: typeof import('./tool-registry');
let DeepSeekClient: typeof import('./deepseek-client').DeepSeekClient;
let costMicros: typeof import('./pricing').costMicros;
const sentToProvider: string[] = [];
const errors: unknown[] = [];

function memoryStore() {
  const conversations = new Map<string, ConversationState>();
  const store: ChatStore = {
    load: async (id) => structuredClone(conversations.get(id) ?? null),
    async create() {
      const conversation = { id: `c${conversations.size + 1}`, historyStartSeq: 0, messages: [], refs: [] };
      conversations.set(conversation.id, conversation);
      return structuredClone(conversation);
    },
    async append(id, messages: NewChatMessage[], refs = []) {
      const conversation = conversations.get(id)!;
      const rows = messages.map((message) => ({ ...structuredClone(message), id: `m${message.seq}` }));
      conversation.messages.push(...rows);
      conversation.refs.push(...refs);
      return rows;
    },
    async discard() {},
    setHistoryStart: async () => {},
    recordUsage: async () => {},
  };
  return { store, conversations };
}

async function seed() {
  await prisma.company.create({ data: { id: COMPANY, name: 'Empresa Teste', slug: 'empresa-teste' } });
  await prisma.propertyType.create({ data: { id: 'type', company_id: COMPANY, description: 'Imóvel' } });
  await prisma.owner.create({ data: { id: 'owner', company_id: COMPANY, name: 'Beltrano Dono', internal_code: '1', cpf: '529.982.247-25' } });
  await prisma.tenant.create({ data: { id: 'tenant', company_id: COMPANY, name: 'Fulano Inquilino', internal_code: '1' } });
  await prisma.agency.createMany({
    data: [
      { id: 'agency-h', company_id: COMPANY, trade_name: 'Imobiliária Horizonte', legal_name: 'Horizonte Ltda', cnpj: '11.222.333/0001-81', commission_percentage: 8 },
      { id: 'agency-c', company_id: COMPANY, trade_name: 'Imobiliária Central', legal_name: 'Central Ltda', cnpj: '44.555.666/0001-92', commission_percentage: 5 },
    ],
  });

  const property = (id: string, title: string, status: 'OCCUPIED' | 'AVAILABLE' | 'SOLD', street: string, number: string, extra: {
    purchase: [string, number]; venal: number; agency?: string; iptu?: object[]; propertyTax?: number;
  }) => prisma.property.create({
    data: {
      id, company_id: COMPANY, owner_id: 'owner', type_id: 'type', title, agency_id: extra.agency,
      bedrooms: 2, bathrooms: 1, half_bathrooms: 0, garage_spaces: 1, area_total: 60, area_built: 55, frontage: 6,
      furnished: false, tax_registration: id,
      values: {
        create: {
          status, condo_fee: 500, property_tax: extra.propertyTax ?? 0,
          purchase_date: new Date(extra.purchase[0]), purchase_value: extra.purchase[1], market_value: extra.venal,
        },
      },
      addresses: { create: { address: { create: { zip_code: '17000-000', street, number, district: 'Centro', city: 'Bauru', state: 'SP', country: 'BR' } } } },
      ...(extra.iptu ? { iptus: { create: extra.iptu as never } } : {}),
    },
  });

  await property('p1', 'Edifício Aurora 12', 'OCCUPIED', 'Rua das Palmeiras', '61', {
    purchase: ['2024-02-15', 800_000], venal: 700_000, agency: 'agency-h', propertyTax: 2400,
    iptu: [{ year: 2026, property_tax: 2400, payment_condition: 'IN_FULL_15_DISCOUNT', property_tax_cash: 2040, property_tax_cash_due_date: new Date('2026-02-10') }],
  });
  await property('p2', 'Casa Jacarandá', 'OCCUPIED', 'Rua Portugal', '280', { purchase: ['2025-09-30', 450_000], venal: 400_000, agency: 'agency-c' });
  await property('p3', 'Sobrado Ipê', 'AVAILABLE', 'Avenida Brasil', '1500', { purchase: ['2026-08-05', 380_000], venal: 350_000 });
  await property('p4', 'Sala Comercial Cedro', 'AVAILABLE', 'Rua Chile', '45', { purchase: ['2023-06-10', 220_000], venal: 200_000 });
  await property('p5', 'Terreno Pinheiro', 'SOLD', 'Rua Peru', '9', { purchase: ['2020-01-10', 100_000], venal: 90_000 });

  const lease = (id: string, propertyId: string, agency: string, rent: number, percent: number, commission: number) => prisma.lease.create({
    data: {
      id, company_id: COMPANY, property_id: propertyId, type_id: 'type', owner_id: 'owner', tenant_id: 'tenant', agency_id: agency,
      contract_number: id.toUpperCase(), start_date: day(-200), end_date: day(160), rent_amount: rent, rent_due_day: 5,
      agency_commission: percent, commission_amount: commission,
    },
  });
  await lease('l1', 'p1', 'agency-h', 4000, 8, 320);
  await lease('l2', 'p2', 'agency-c', 2600, 5, 130);

  await prisma.financialInstitution.create({ data: { id: 'bank', company_id: COMPANY, name: 'Banco' } });
  await prisma.category.create({ data: { id: 'income', company_id: COMPANY, name: 'Aluguéis', type: 'INCOME' } });
  for (const [index, amount] of INCOME.entries()) {
    await prisma.transaction.create({
      data: {
        id: `tx-${index}`, company_id: COMPANY, event_date: day(-20 - 30 * index), effective_date: day(-20 - 30 * index),
        financial_institution_id: 'bank', description: 'Aluguel', amount, category_id: 'income', status: 'COMPLETED',
      },
    });
  }
}

describe.skipIf(!enabled)('avaliação com o modelo real (AI_EVAL=1)', () => {
  const memory = memoryStore();
  let deps: SendChatMessageDeps;

  beforeAll(async () => {
    db = new PGlite();
    server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
    const prismaCli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
    const schema = execFileSync(process.execPath, [prismaCli, 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema.prisma', '--script'], {
      encoding: 'utf8', timeout: 60_000, env: { ...process.env, DATABASE_URL: 'postgresql://build:build@127.0.0.1:5432/build' },
    });
    await db.exec(schema);
    const grants = readFileSync('scripts/ai-readonly-grants.sql', 'utf8')
      .replace(/--.*$/gm, '').split(';').map((statement) => statement.trim()).filter((statement) => /^GRANT (USAGE|SELECT)/.test(statement));
    await db.exec(['CREATE ROLE nairim_ai_ro NOLOGIN', ...grants].join(';\n'));
    await server.start();
    state.url = `postgresql://postgres@${server.getServerConn()}/postgres?sslmode=disable`;

    prisma = (await import('@/infra/database/prisma')).default;
    registry = await import('./tool-registry');
    ({ DeepSeekClient } = await import('./deepseek-client'));
    ({ costMicros } = await import('./pricing'));
    await seed();
    // Daqui em diante, tudo roda com as mesmas permissões do usuário de produção.
    await db.exec('SET ROLE nairim_ai_ro');

    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
      sentToProvider.push(String(init?.body ?? ''));
      return realFetch(url, init);
    });
    deps = {
      llm: new DeepSeekClient({ apiKey: process.env.DEEPSEEK_API_KEY!, baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' }),
      store: memory.store,
      tools: registry.createToolRunner({
        companyId: COMPANY, db: prisma as never, today: () => today, access: () => true, loadAccess: async () => () => true,
        onError: (tool, error) => errors.push({ tool, error }),
      }),
      today: () => today,
      now: () => Date.now(),
      costMicros: (usage: LlmUsage, model: string, at: Date) => costMicros(usage, model, at),
      onError: (error) => errors.push(error),
    };
  }, 120_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await prisma?.$disconnect();
    await server?.stop();
    await db?.close();
  }, 30_000);

  async function ask(text: string, conversationId: string | null = null) {
    const events: ChatStreamEvent[] = [];
    await sendChatMessage({ conversationId, text, clientMessageId: `eval-${Math.random().toString(36).slice(2, 12)}`, userKey: 'eval' }, deps, (event) => events.push(event));
    const meta = events.find((event) => event.type === 'meta') as Extract<ChatStreamEvent, { type: 'meta' }>;
    const final = events.find((event) => event.type === 'final') as Extract<ChatStreamEvent, { type: 'final' }> | undefined;
    const messages = memory.conversations.get(meta.conversationId)!.messages;
    const tools = messages.filter((message) => message.role === 'TOOL').map((message) => message.toolName);
    const issues = messages.filter((message) => message.role === 'ASSISTANT').at(-1)?.groundingIssues ?? [];
    // AI_EVAL_LOG=<arquivo> guarda o que o modelo respondeu (dados sintéticos), para avaliar tom e conteúdo.
    if (process.env.AI_EVAL_LOG) {
      appendFileSync(process.env.AI_EVAL_LOG, `\nP: ${text}\nR: ${final?.text}\n(${final?.grounding}; consultas da conversa: ${tools.join(', ') || 'nenhuma'})\n`);
    }
    return { conversationId: meta.conversationId, final, tools, issues, events };
  }

  const expectGrounded = (answer: Awaited<ReturnType<typeof ask>>) => {
    expect(answer.final, JSON.stringify(answer.events.filter((event) => event.type === 'error'))).toBeDefined();
    // Em caso de falha, mostra o texto e os números/referências que o verificador não achou nos dados.
    const detail = JSON.stringify({ texto: answer.final?.text, motivos: answer.issues, ferramentas: answer.tools }, null, 1);
    expect(answer.final?.answerKind, detail).toBe('ANSWER');
    expect(answer.final?.grounding, detail).toBe('VERIFIED');
  };

  it('1. média das receitas dos últimos 6 meses, e a cobrança "é só dividir por 6"', async () => {
    const first = await ask('Qual a média total das receitas da empresa nos últimos 6 meses?');
    expectGrounded(first);
    expect(first.tools).toContain('resumo_financeiro');
    expect(first.final!.text).toContain('R$ 33.000,00');

    const second = await ask('Nossa, só dividir por 6 o valor total, não consegue fazer este cálculo?', first.conversationId);
    expectGrounded(second);
    expect(second.final!.text).toContain('R$ 33.000,00');
    expect(second.final!.text).not.toMatch(/não faço cálculos|não consigo calcular/i);
  }, 180_000);

  it('2. imóveis vagos hoje: o número e depois os nomes', async () => {
    const first = await ask('Quantos imóveis estão vagos hoje?');
    expectGrounded(first);
    expect(first.final!.text).toMatch(/\b2\b|dois/i);

    const second = await ask('Mostre os nomes deles', first.conversationId);
    expectGrounded(second);
    expect(second.tools).toContain('listar_imoveis');
    expect(second.final!.text).toContain('Sobrado Ipê');
    expect(second.final!.text).toContain('Sala Comercial Cedro');
    expect(second.final!.text).not.toMatch(/não consigo|tela de Imóveis/i);
  }, 180_000);

  it('3. último imóvel comprado', async () => {
    const answer = await ask('Qual foi o último imóvel comprado?');
    expectGrounded(answer);
    expect(answer.tools).toContain('listar_imoveis');
    expect(answer.final!.text).toContain('Sobrado Ipê');
    expect(answer.final!.text).toMatch(/05\/08\/2026|agosto de 2026/i);
  }, 180_000);

  it('4. valor do patrimônio em imóveis', async () => {
    const answer = await ask('Qual o valor do meu patrimônio em imóveis?');
    expectGrounded(answer);
    expect(answer.tools).toContain('patrimonio_imoveis');
    expect(answer.final!.text).toContain('R$ 1.850.000,00');
  }, 180_000);

  it('5. IPTU do imóvel de um endereço', async () => {
    const answer = await ask('Qual o valor do IPTU do imóvel da Rua das Palmeiras, 61?');
    expectGrounded(answer);
    expect(answer.tools).toContain('detalhe_imovel');
    expect(answer.final!.text).toMatch(/2\.400,00|2\.040,00/);
  }, 180_000);

  it('6. repasse para a imobiliária e qual imobiliária', async () => {
    const answer = await ask('Qual o repasse para a imobiliária do imóvel da Rua Portugal, 280 e para qual imobiliária?');
    expectGrounded(answer);
    expect(answer.tools).toContain('detalhe_imovel');
    expect(answer.final!.text).toContain('Imobiliária Central');
    expect(answer.final!.text).toMatch(/5\s?%/);
    expect(answer.final!.text).toContain('R$ 130,00');
  }, 180_000);

  it('nenhum nome cadastrado nem endereço de imóvel foi enviado ao provedor, e nenhuma consulta falhou', () => {
    expect(sentToProvider.length).toBeGreaterThan(6);
    const everything = sentToProvider.join('\n');
    for (const name of PRIVATE) expect(everything, name).not.toContain(name);
    expect(errors).toEqual([]);
  });
});
