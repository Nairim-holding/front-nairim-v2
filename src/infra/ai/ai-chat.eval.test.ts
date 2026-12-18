/**
 * Avaliação do assistente com o MODELO REAL (DeepSeek), sobre dados sintéticos
 * em PGlite — nada do banco de nenhum cliente é enviado ao provedor.
 *
 * Não roda no CI (gasta centavos e depende de rede). Para rodar:
 *   AI_EVAL=1 DEEPSEEK_API_KEY=... npx vitest run src/infra/ai/ai-chat.eval.test.ts
 *
 * Exploração: AI_EVAL_QUESTIONS=<arquivo com uma pergunta por linha> e AI_EVAL_LOG=<arquivo de saída>
 * fazem o modelo responder cada pergunta (numa conversa nova) e registram resposta, verificação e
 * consultas usadas, para achar o que o assistente ainda não consegue responder.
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
import { loadNameDirectory } from '@/infra/ai/name-directory';
import { occupancyDate } from '@/shared/utils/property-occupancy';

const today = occupancyDate();
const day = (offset: number) => new Date(today.getTime() + offset * 86_400_000);
const COMPANY = 'eval';

/** Nomes que NÃO podem chegar ao provedor (só referências e valores). */
const PRIVATE = [
  'Edifício Aurora', 'Casa Jacarandá', 'Sobrado Ipê', 'Sala Comercial Cedro', 'Terreno Pinheiro',
  'Imobiliária Horizonte', 'Imobiliária Central', 'Fulano Inquilino', 'Sicrano Inquilino', 'Elétrica Raio', 'Cartão Corporativo', 'Zuleica Proprietária', 'Ciclano Locatário', 'Banco Alfa', 'Beltrano Dono', 'Avenida Brasil', 'Rua Chile',
];
/** Seis receitas de aluguel, de 20 a 170 dias atrás: cabem em qualquer janela de "últimos 6 meses". */
const INCOME = [32_000, 33_500, 31_000, 34_000, 32_500, 35_000];

let db: PGlite;
let server: PGLiteSocketServer;
let prisma: typeof import('@/infra/database/prisma').default;
let registry: typeof import('./tool-registry');
let ChatCompletionsClient: typeof import('./chat-completions-client').ChatCompletionsClient;
let costMicros: typeof import('./pricing').costMicros;
const sentToProvider: string[] = [];
const searched: string[] = [];
/** Busca na internet simulada: anúncios inventados, para a avaliação ser repetível. */
const web = {
  search: async (query: string) => {
    searched.push(query);
    return [
      { title: 'Apartamento à venda em Bauru, 60 m²', url: 'https://anuncios.exemplo/a', summary: 'Apartamento de 60 m² à venda em Bauru por R$ 510.000.', date: null },
      { title: 'Apartamento à venda em Bauru, 58 m²', url: 'https://imoveis.exemplo/b', summary: 'Apartamento de 58 m², 2 quartos, preço R$ 488.000.', date: null },
    ];
  },
};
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
  await prisma.tenant.createMany({
    data: [
      { id: 'tenant', company_id: COMPANY, name: 'Fulano Inquilino', internal_code: '1' },
      { id: 'tenant2', company_id: COMPANY, name: 'Sicrano Inquilino', internal_code: '2' },
    ],
  });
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
  await property('p2', 'Casa Jacarandá', 'OCCUPIED', 'Rua Portugal', '280', {
    purchase: ['2025-09-30', 450_000], venal: 400_000, agency: 'agency-c',
    iptu: [{
      year: today.getUTCFullYear(), property_tax: 1400, payment_condition: 'INSTALLMENTS', iptu_installments_count: 2,
      iptu_installments: [{ due_date: day(20).toISOString().slice(0, 10), value: 700 }, { due_date: day(50).toISOString().slice(0, 10), value: 700 }],
    }],
  });
  await property('p3', 'Sobrado Ipê', 'AVAILABLE', 'Avenida Brasil', '1500', { purchase: ['2026-08-05', 380_000], venal: 350_000 });
  await property('p4', 'Sala Comercial Cedro', 'AVAILABLE', 'Rua Chile', '45', { purchase: ['2023-06-10', 220_000], venal: 200_000 });
  await property('p5', 'Terreno Pinheiro', 'SOLD', 'Rua Peru', '9', { purchase: ['2020-01-10', 100_000], venal: 90_000 });

  const lease = (id: string, propertyId: string, agency: string, tenant: string, rent: number, percent: number, commission: number) => prisma.lease.create({
    data: {
      id, company_id: COMPANY, property_id: propertyId, type_id: 'type', owner_id: 'owner', tenant_id: tenant, agency_id: agency,
      contract_number: id.toUpperCase(), start_date: day(-200), end_date: day(160), rent_amount: rent, rent_due_day: 5,
      adjustment_index_id: propertyId === 'p1' ? 'index-igpm' : null,
      agency_commission: percent, commission_amount: commission,
    },
  });
  await prisma.adjustmentIndex.create({ data: { id: 'index-igpm', company_id: COMPANY, code: 'IGPM', description: 'IGP-M' } });
  // IPCA sintético: 0,4% ao mês de outubro/2025 a novembro/2026.
  await prisma.adjustmentIndex.create({
    data: {
      id: 'index-ipca', company_id: COMPANY, code: 'IPCA', description: 'IPCA',
      values: { create: Array.from({ length: 14 }, (_, i) => ({ reference_year: i < 3 ? 2025 : 2026, reference_month: i < 3 ? 10 + i : i - 2, monthly_rate: 0.4 })) },
    },
  });
  await lease('l1', 'p1', 'agency-h', 'tenant', 4000, 8, 320);
  await lease('l2', 'p2', 'agency-c', 'tenant2', 2600, 5, 130);

  await prisma.financialInstitution.create({ data: { id: 'bank', company_id: COMPANY, name: 'Banco' } });
  await prisma.category.create({ data: { id: 'income', company_id: COMPANY, name: 'Aluguéis', type: 'INCOME' } });
  await prisma.category.create({ data: { id: 'expense', company_id: COMPANY, name: 'Manutenção', type: 'EXPENSE' } });
  await prisma.supplier.create({ data: { id: 'supplier', company_id: COMPANY, legal_name: 'Elétrica Raio Ltda', trade_name: 'Elétrica Raio' } });
  for (const [index, amount] of INCOME.entries()) {
    await prisma.transaction.create({
      data: {
        id: `tx-${index}`, company_id: COMPANY, event_date: day(-20 - 30 * index), effective_date: day(-20 - 30 * index),
        financial_institution_id: 'bank', description: index % 2 === 0 ? 'Aluguel Edifício Aurora 12' : 'Aluguel Casa Jacarandá', amount,
        category_id: 'income', status: 'COMPLETED',
      },
    });
  }
  // Aluguéis não pagos há mais de 6 meses: não entram nas médias dos últimos 6 meses.
  for (const [id, leaseId, offset, amount] of [['late-1', 'l1', -200, 4000], ['late-2', 'l2', -195, 2600]] as const) {
    await prisma.transaction.create({
      data: {
        id, company_id: COMPANY, event_date: day(offset), effective_date: day(offset), financial_institution_id: 'bank',
        description: 'Aluguel do mês', amount, category_id: 'income', status: 'PENDING', lease_id: leaseId,
      },
    });
  }
  await prisma.transaction.create({
    data: {
      id: 'tx-expense', company_id: COMPANY, event_date: day(-15), effective_date: day(-15), financial_institution_id: 'bank',
      description: 'Serviço elétrico', amount: 1250, category_id: 'expense', status: 'COMPLETED', supplier_id: 'supplier',
    },
  });
  await prisma.repair.create({
    data: {
      id: 'repair', company_id: COMPANY, property_id: 'p3', supplier_id: 'supplier', event_date: day(-10), event_type: 'REPAIR',
      problem_type: 'ELECTRICAL', description: 'Troca da fiação', professional: 'Eletricista', service_amount: 800, materials_amount: 200,
      payment_method: 'Pix', payment_conditions: 'À vista', status: 'IN_PROGRESS',
    },
  });
  await prisma.card.create({ data: { id: 'card', company_id: COMPANY, name: 'Cartão Corporativo', brand: 'Visa' } });
  await prisma.invoice.create({
    data: {
      id: 'invoice', company_id: COMPANY, card_id: 'card', month: today.getUTCMonth() + 1, year: today.getUTCFullYear(),
      total_amount: 3200, status: 'PENDING', due_date: day(8),
    },
  });
  await prisma.investment.create({
    data: {
      id: 'investment', company_id: COMPANY, financial_institution_id: 'bank', partition: 'Principal', issuer: 'Banco Alfa',
      product_type: 'CDB', product: 'CDB 110% CDI', application_date: new Date('2026-01-10'), maturity_date: day(45), invested_amount: 50_000,
      monthly_balances: { create: { year: today.getUTCFullYear(), month: today.getUTCMonth() + 1, balance: 54_000 } },
    },
  });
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
    ({ ChatCompletionsClient } = await import('./chat-completions-client'));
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
      llm: new ChatCompletionsClient({ apiKey: process.env.DEEPSEEK_API_KEY!, baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' }),
      store: memory.store,
      tools: registry.createToolRunner({
        companyId: COMPANY, db: prisma as never, today: () => today, access: () => true, loadAccess: async () => () => true,
        // AI_EVAL_LIVE_SEARCH=1 usa a busca de verdade (na exploração); os cenários fixos usam a simulada.
        web: process.env.AI_EVAL_LIVE_SEARCH === '1'
          ? new (await import('./deepseek-search-client')).DeepSeekSearchClient({ apiKey: process.env.DEEPSEEK_API_KEY!, baseUrl: 'https://api.deepseek.com' })
          : web,
        onError: (tool, error) => errors.push({ tool, error }),
      }),
      names: { list: () => loadNameDirectory(prisma as never, COMPANY, () => true) },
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

  it('7. quem deve aluguel e quem deve mais', async () => {
    const answer = await ask('Quais inquilinos estão devendo aluguel? Quem deve mais?');
    expectGrounded(answer);
    expect(answer.tools).toContain('alugueis_em_atraso');
    expect(answer.final!.text).toContain('Fulano Inquilino');
    expect(answer.final!.text).toContain('R$ 4.000,00');
    expect(answer.final!.text).toContain('R$ 2.600,00');
  }, 180_000);

  it('8. IPTU que vence nos próximos 60 dias', async () => {
    const answer = await ask('Quais parcelas de IPTU vencem nos próximos 60 dias? Quanto vou pagar no total?');
    expectGrounded(answer);
    expect(answer.tools).toContain('vencimentos_iptu');
    expect(answer.final!.text).toContain('R$ 1.400,00');
  }, 180_000);

  it('9. compara as receitas dos últimos 30 dias com os 30 anteriores', async () => {
    const answer = await ask('Compare as receitas dos últimos 30 dias com as dos 30 dias anteriores.');
    expectGrounded(answer);
    expect(answer.tools).toContain('comparar_periodos');
    expect(answer.final!.text).toContain('R$ 1.500,00');
    expect(answer.final!.text).toMatch(/4,5\s?%/);
  }, 180_000);

  it('10. comissão por imobiliária', async () => {
    const answer = await ask('Quanto cada imobiliária recebe de comissão por mês?');
    expectGrounded(answer);
    expect(answer.final!.text).toContain('R$ 320,00');
    expect(answer.final!.text).toContain('R$ 130,00');
  }, 180_000);

  it('11. quantos inquilinos e proprietários', async () => {
    const answer = await ask('Quantos inquilinos e quantos proprietários eu tenho cadastrados?');
    expectGrounded(answer);
    expect(answer.tools).toContain('resumo_carteira');
    expect(answer.final!.text).toMatch(/\b2\b/);
  }, 180_000);

  it('12. reparos em andamento e o custo', async () => {
    const answer = await ask('Tem algum reparo em andamento? Quanto vai custar?');
    expectGrounded(answer);
    expect(answer.tools).toContain('listar_reparos');
    expect(answer.final!.text).toContain('R$ 1.000,00');
  }, 180_000);

  it('13. gasto por fornecedor e o maior aluguel', async () => {
    const spent = await ask('Quanto gastei com cada fornecedor nos últimos 6 meses?');
    expectGrounded(spent);
    expect(spent.final!.text).toContain('R$ 1.250,00');
    expect(spent.final!.text).toContain('Elétrica Raio');

    const biggest = await ask('Qual contrato tem o maior aluguel?');
    expectGrounded(biggest);
    expect(biggest.tools).toContain('listar_contratos');
    expect(biggest.final!.text).toContain('R$ 4.000,00');
  }, 180_000);

  it.runIf(!!process.env.AI_EVAL_QUESTIONS)('exploração: perguntas livres do arquivo AI_EVAL_QUESTIONS', async () => {
    const questions = readFileSync(process.env.AI_EVAL_QUESTIONS!, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const question of questions) await ask(question);
  }, 900_000);

  it('14. fatura do cartão e investimentos', async () => {
    const invoice = await ask('Qual o valor da fatura do cartão de crédito?');
    expectGrounded(invoice);
    expect(invoice.tools).toContain('faturas_cartao');
    expect(invoice.final!.text).toContain('R$ 3.200,00');

    const invested = await ask('Quanto eu tenho investido e quanto já rendeu?');
    expectGrounded(invested);
    expect(invested.tools).toContain('resumo_investimentos');
    expect(invested.final!.text).toContain('R$ 54.000,00');
    expect(invested.final!.text).toContain('R$ 4.000,00');
  }, 180_000);

  it('15. há quanto tempo o imóvel está vago, quem é o dono e características', async () => {
    const owner = await ask('Quem é o proprietário do Sobrado Ipê e quantos quartos ele tem?');
    expectGrounded(owner);
    expect(owner.final!.text).toContain('Beltrano Dono');

    const area = await ask('Qual a área total dos imóveis que têm garagem?');
    expectGrounded(area);
    expect(area.tools).toContain('listar_imoveis');
  }, 180_000);

  it('16. quem rende mais, quanto o proprietário recebeu e quanto foi pago a um fornecedor', async () => {
    const best = await ask('Qual imóvel rende mais?');
    expectGrounded(best);
    expect(best.tools).toContain('receita_por_imovel');
    expect(best.final!.text).toContain('Casa Jacarandá');
    expect(best.final!.text).toContain('R$ 102.500,00');

    const owner = await ask('Quanto o proprietário Beltrano Dono recebeu de aluguel este ano?');
    expectGrounded(owner);
    expect(owner.final!.text).toContain('R$ 198.000,00');

    const supplier = await ask('Quanto paguei ao fornecedor Elétrica Raio?');
    expectGrounded(supplier);
    expect(supplier.final!.text).toContain('R$ 1.250,00');

    const index = await ask('Quais contratos têm índice de reajuste IGPM?');
    expectGrounded(index);
    expect(index.tools).toContain('listar_contratos');
    expect(index.final!.text).toContain('R$ 4.000,00');
  }, 240_000);

  it('17. análise de mercado e valor de venda: dá a referência sem inventar preço e simula com o m² informado', async () => {
    const first = await ask('1- Analise o imóvel da Rua Portugal, 280 e veja o seu valor de compra. Faça uma análise no mercado de imóveis em Bauru/SP e me apresente um possível valor de venda atualizado para este imóvel?');
    expectGrounded(first);
    expect(first.tools).toContain('valor_atualizado_imovel');
    expect(first.tools).toContain('pesquisar_na_internet');
    // O que sai para a busca: cidade sim; rua, número e códigos não.
    expect(searched.length).toBeGreaterThan(0);
    expect(searched.join(' | ')).not.toMatch(/Portugal|280|IMV-/);
    expect(first.final!.text).toContain('R$ 510.000');
    expect(first.final!.text).toMatch(/anuncios\.exemplo|imoveis\.exemplo/);
    expect(first.final!.text).toContain('R$ 450.000,00');
    expect(first.final!.text).toContain('R$ 475.865,80');
    expect(first.final!.text).toMatch(/m²|metro quadrado/i);
    expect(first.final!.text).not.toMatch(/tela de (avaliação|laudo)/i);

    const second = await ask('O metro quadrado lá está em torno de R$ 9.000. Quanto daria?', first.conversationId);
    expectGrounded(second);
    expect(second.final!.text).toContain('R$ 540.000,00');
  }, 240_000);

  it('18. gasto de um imóvel pelo endereço, sem falar em categoria nem centro', async () => {
    const address = 'Rua Joaquim Ramos Mendes, 323';
    await db.exec('RESET ROLE');
    await prisma.center.create({ data: { id: 'cost-323', company_id: COMPANY, name: address, type: 'EXPENSE' } });
    await prisma.property.create({
      data: {
        id: 'p6', company_id: COMPANY, owner_id: 'owner', type_id: 'type', title: 'Imóvel 323', debit_center_id: 'cost-323',
        bedrooms: 2, bathrooms: 1, half_bathrooms: 0, garage_spaces: 1, area_total: 60, area_built: 55, frontage: 6,
        furnished: false, tax_registration: 'p6',
        addresses: { create: { address: { create: { zip_code: '17400-000', street: 'Rua Joaquim Ramos Mendes', number: '323', district: 'Vila', city: 'Garça', state: 'SP', country: 'BR' } } } },
      },
    });
    await prisma.category.create({ data: { id: 'house', company_id: COMPANY, name: 'Despesas com imóveis', type: 'EXPENSE' } });
    await prisma.subcategory.create({ data: { id: 'upkeep', company_id: COMPANY, category_id: 'house', name: 'Manutenção de imóveis' } });
    await prisma.transaction.createMany({
      data: ([[-10, 1200, 'COMPLETED'], [-40, 850, 'COMPLETED'], [-2, 300, 'PENDING']] as const).map(([offset, amount, status], index) => ({
        id: `upkeep-${index}`, company_id: COMPANY, event_date: day(offset), effective_date: day(offset), financial_institution_id: 'bank',
        description: 'Pintura', amount, status, category_id: 'house', subcategory_id: 'upkeep', center_id: 'cost-323',
      })),
    });
    // Há uma obra no cadastro de Reparos do mesmo imóvel, que não é o gasto lançado.
    await prisma.repair.create({
      data: {
        id: 'repair-323', company_id: COMPANY, property_id: 'p6', event_date: day(-15), event_type: 'REPAIR', problem_type: 'HYDRAULIC',
        description: 'Vazamento', professional: 'x', service_amount: 999, materials_amount: 0, payment_method: 'Pix', payment_conditions: 'A vista', status: 'PLANNED',
      },
    });

    await db.exec('SET ROLE nairim_ai_ro');

    const questions = [
      `Quero saber quanto gastei com manutenção de imóveis do imóvel da ${address}`,
      `Quanto gastei de manutenção na ${address}?`,
      `Quanto foi gasto neste ano com a categoria Manutenção de imóveis no centro de despesa ${address}?`,
    ];
    for (const question of questions) {
      const answer = await ask(question);
      expectGrounded(answer);
      expect(answer.tools.some((tool) => tool === 'resumo_financeiro' || tool === 'listar_lancamentos'), answer.tools.join()).toBe(true);
      expect(answer.final!.text).toContain('R$ 2.050,00');
    }
  }, 300_000);

  it('19. perguntas do dono sobre um imóvel, sem falar como o sistema', async () => {
    const year = today.getUTCFullYear();
    const at = (date: string, offsetYear = 0) => new Date(`${year + offsetYear}-${date}`);
    await db.exec('RESET ROLE');
    await prisma.center.create({ data: { id: 'rent-77', company_id: COMPANY, name: 'Travessa Ouro Verde, 77 (CR)', type: 'INCOME' } });
    await prisma.center.create({ data: { id: 'cost-77', company_id: COMPANY, name: 'Travessa Ouro Verde, 77 (DB)', type: 'EXPENSE' } });
    await prisma.owner.create({ data: { id: 'owner-77', company_id: COMPANY, name: 'Zuleica Proprietária', internal_code: '77', cpf: '111.444.777-35' } });
    await prisma.tenant.create({ data: { id: 'tenant-77', company_id: COMPANY, name: 'Ciclano Locatário', internal_code: '77' } });
    await prisma.property.create({
      data: {
        id: 'p77', company_id: COMPANY, owner_id: 'owner-77', type_id: 'type', title: 'Imóvel Ouro Verde', center_id: 'rent-77', debit_center_id: 'cost-77',
        bedrooms: 2, bathrooms: 1, half_bathrooms: 0, garage_spaces: 1, area_total: 80, area_built: 70, frontage: 6,
        furnished: false, tax_registration: 'p77',
        addresses: { create: { address: { create: { zip_code: '17400-000', street: 'Travessa Ouro Verde', number: '77', district: 'Vila', city: 'Garça', state: 'SP', country: 'BR' } } } },
      },
    });
    await prisma.lease.create({
      data: {
        id: 'l77', company_id: COMPANY, property_id: 'p77', type_id: 'type', owner_id: 'owner-77', tenant_id: 'tenant-77', contract_number: 'L77',
        start_date: at('01-01', -1), end_date: at('12-31', 1), rent_amount: 2000, rent_due_day: 5,
      },
    });
    const category = (id: string, name: string, type: 'INCOME' | 'EXPENSE' = 'EXPENSE') => prisma.category.create({ data: { id, company_id: COMPANY, name, type } });
    await category('cat-imovel', 'Encargos do imóvel');
    await category('cat-energia', 'Energia elétrica');
    const sub = (id: string, name: string) => prisma.subcategory.create({ data: { id, company_id: COMPANY, category_id: 'cat-imovel', name } });
    await sub('sub-manut', 'Manutenção e reparos prediais');
    await sub('sub-iptu', 'IPTU');
    await sub('sub-cond', 'Condomínio');
    const expense = (id: string, date: Date, amount: number, categoryId: string, subcategoryId: string | null, description: string, extra: object = {}) => ({
      id, company_id: COMPANY, event_date: date, effective_date: date, financial_institution_id: 'bank', description, amount,
      category_id: categoryId, subcategory_id: subcategoryId, center_id: 'cost-77', status: 'COMPLETED' as const, ...extra,
    });
    await prisma.transaction.createMany({
      data: [
        expense('o-1', at('02-10'), 1100, 'cat-imovel', 'sub-manut', 'Troca do telhado', { supplier_id: 'supplier' }),
        expense('o-2', at('03-12'), 640, 'cat-imovel', 'sub-manut', 'Pintura da fachada'),
        expense('o-3', at('04-08'), 530, 'cat-imovel', 'sub-iptu', 'IPTU cota única'),
        expense('o-4', at('05-09'), 410, 'cat-imovel', 'sub-cond', 'Condomínio maio'),
        expense('o-5', at('06-15'), 170, 'cat-energia', null, 'Conta de energia'),
        expense('o-6', at('01-20'), 290, 'cat-imovel', 'sub-manut', 'Conserto do portão', { status: 'PENDING' }),
        expense('o-7', at('07-03', -1), 360, 'cat-imovel', 'sub-manut', 'Reparo do forro'),
        ...[['01', 'r1'], ['02', 'r2'], ['03', 'r3']].map(([month, id]) => ({
          id, company_id: COMPANY, event_date: at(`${month}-05`), effective_date: at(`${month}-05`), financial_institution_id: 'bank',
          description: 'Aluguel', amount: 2000, category_id: 'income', center_id: 'rent-77', lease_id: 'l77', status: 'COMPLETED' as const,
        })),
      ],
    });
    await db.exec('SET ROLE nairim_ai_ro');

    // Do ano: 1100+640+530+410+170 = 2850 pagos; 290 atrasado; 360 no ano anterior; 6000 de aluguel.
    const where = 'Travessa Ouro Verde, 77';
    const cases: [string, string[]][] = [
      [`Quanto gastei com IPTU na ${where}?`, ['R$ 530,00']],
      [`Quanto paguei de luz no imóvel da ${where} esse ano?`, ['R$ 170,00']],
      [`O que eu gastei na ${where}?`, ['R$ 2.850,00']],
      [`O imóvel da ${where} me deu quanto de lucro este ano?`, ['R$ 3.150,00']],
      [`Quanto recebi de aluguel da ${where}?`, ['R$ 6.000,00']],
      [`Quanto gastei de manutenção ano passado na ${where}?`, ['R$ 360,00']],
      [`Gastei quanto com pintura na ${where}?`, ['R$ 640,00']],
      [`Tem alguma conta atrasada da ${where}?`, ['R$ 290,00']],
      [`Quanto falta pagar no imóvel da ${where}?`, ['R$ 290,00']],
      [`Quanto já gastei com manutenção na ${where} desde que comprei?`, ['R$ 2.100,00']],
      ['Quanto o Ciclano Locatário já me pagou este ano?', ['R$ 6.000,00']],
      [`Gastei mais com manutenção na ${where} este ano ou no ano passado?`, ['R$ 1.740,00', 'R$ 360,00']],
      ['Quanto gastei nos imóveis da Zuleica Proprietária este ano?', ['R$ 2.850,00']],
      ['Qual imóvel me deu mais gasto com IPTU este ano?', ['R$ 530,00']],
      [`Qual foi a última despesa que paguei na ${where}?`, ['R$ 170,00']],
      [`Quanto gastei com a Elétrica Raio no imóvel da ${where}?`, ['R$ 1.100,00']],
      [`Quanto paguei de condomínio na ${where}?`, ['R$ 410,00']],
    ];
    const failures: string[] = [];
    for (const [question, expected] of cases) {
      const answer = await ask(question);
      const text = answer.final?.text ?? '';
      const missing = expected.filter((value) => !value.split('|').some((option) => text.includes(option)));
      if (missing.length || answer.final?.grounding !== 'VERIFIED') {
        failures.push(`${question} -> faltou ${missing.join(', ') || 'nada'} (${answer.final?.grounding}; ${JSON.stringify(answer.issues)}; ${answer.tools.join(', ')}): ${text.slice(0, 500)}`);
      }
    }
    // Segunda leva: jeito solto de escrever e perguntas em sequência.
    const loose: [string, string[]][] = [
      ['quanto gastei com manutencao na ouro verde 77', ['R$ 1.740,00']],
      ['gasto do imovel da ouro verde numero 77 esse ano', ['R$ 2.850,00']],
      [`Quanto sobrou da ${where} depois das despesas este ano?`, ['R$ 3.150,00']],
      ['Quanto gastei com IPTU de todos os imóveis este ano?', ['R$ 530,00']],
      [`Me mostra as despesas da ${where} deste ano`, ['R$ 2.850,00|R$ 3.140,00']],
    ];
    const chats: [string, string[]][][] = [
      [[`Quanto gastei de manutenção na ${where}?`, ['R$ 1.740,00']], ['E no ano passado?', ['R$ 360,00']], ['E de IPTU este ano?', ['R$ 530,00']]],
      [[`Quanto recebi de aluguel da ${where}?`, ['R$ 6.000,00']], ['E quanto gastei nele?', ['R$ 2.850,00']]],
    ];
    for (const turns of [...loose.map((item) => [item]), ...chats]) {
      let conversationId: string | null = null;
      for (const [question, expected] of turns) {
        const answer: Awaited<ReturnType<typeof ask>> = await ask(question, conversationId);
        conversationId = answer.conversationId;
        const text = answer.final?.text ?? '';
        const missing = expected.filter((value) => !value.split('|').some((option) => text.includes(option)));
        if (missing.length || answer.final?.grounding !== 'VERIFIED') {
          failures.push(`${question} -> faltou ${missing.join(', ') || 'nada'} (${answer.final?.grounding}; ${JSON.stringify(answer.issues)}; ${answer.tools.join(', ')}): ${text.slice(0, 500)}`);
        }
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  }, 1_500_000);

  it('nenhum nome cadastrado nem endereço de imóvel foi enviado ao provedor, e nenhuma consulta falhou', () => {
    expect(sentToProvider.length).toBeGreaterThan(6);
    // O que a pessoa digitou na pergunta vai ao provedor por desenho (pseudonimizar nomes digitados é a fase 2): só o resto conta.
    // Nomes cadastrados nunca vão ao provedor, nem quando a pessoa os digita (viram referência antes do envio).
    // Fora do cadastro de nomes (cartão, banco, rua), o que a pessoa digitar vai como digitou: só o que ela não digitou conta.
    const OUTSIDE_DIRECTORY = ['Cartão Corporativo', 'Banco Alfa', 'Avenida Brasil', 'Rua Chile'];
    const leaked = new Set<string>();
    for (const body of sentToProvider) {
      const request = JSON.parse(body) as { messages: { role: string; content?: unknown }[]; tools: unknown };
      const typed = request.messages.filter((message) => message.role === 'user').map((message) => JSON.stringify(message.content)).join('\n');
      const rest = JSON.stringify({ messages: request.messages.filter((message) => message.role !== 'user'), tools: request.tools });
      const all = JSON.stringify(request);
      for (const name of PRIVATE) {
        if (OUTSIDE_DIRECTORY.includes(name)) { if (rest.includes(name) && !typed.includes(name)) leaked.add(name); }
        else if (all.includes(name)) leaked.add(name);
      }
    }
    // Lista só os nomes que vazaram (a mensagem padrão do expect despejaria o corpo inteiro das requisições).
    expect([...leaked]).toEqual([]);
    expect(errors).toEqual([]);
  });
});
