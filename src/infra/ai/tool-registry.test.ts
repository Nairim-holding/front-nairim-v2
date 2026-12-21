import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('@/infra/config/env', () => ({ env: { DATABASE_URL: 'postgresql://x:x@127.0.0.1:5432/x', NODE_ENV: 'test' } }));
vi.mock('@/infra/auth/session', () => ({}));

import { RefRegistry } from '@/core/ai/pseudonymizer';
import { MENU_RESOURCES } from '@/shared/utils/menu-resources';
import { CHAT_TOOLS, createToolRunner, toDefinition } from './tool-registry';
import { checkQuota, acquireChatSlot, resetChatSlots, MAX_MESSAGES_PER_MINUTE } from './usage-guard';

const runner = (allowed: string[]) => {
  const access = (resource: string) => allowed.includes(resource);
  return createToolRunner({
    companyId: 'a',
    db: {} as never,
    today: () => new Date('2026-12-11T00:00:00.000Z'),
    access,
    loadAccess: async () => access,
  });
};

interface Schema { properties: Record<string, unknown>; required: string[]; additionalProperties: boolean }

describe('contrato das ferramentas', () => {
  it.each(CHAT_TOOLS.map((tool) => [tool.name, tool] as const))('%s não aceita empresa nem ID', (_name, tool) => {
    const schema = toDefinition(tool).function.parameters as unknown as Schema;
    expect(Object.keys(schema.properties).filter((key) => /company|empresa|tenant_id|_id$|^id$|sql/i.test(key))).toEqual([]);
    expect(schema.required).toEqual(Object.keys(schema.properties));
    expect(schema.additionalProperties).toBe(false);
    for (const resource of tool.resources) expect(MENU_RESOURCES.map((item) => item.key)).toContain(resource);
  });

  it.each(CHAT_TOOLS.map((tool) => [tool.name, tool] as const))('%s recusa argumento extra como company_id', (_name, tool) => {
    expect(tool.prepare({ company_id: 'b' }).ok).toBe(false);
  });

  it('só mostra ao modelo o que o usuário pode consultar', () => {
    // O cálculo não lê módulo nenhum: aparece para quem consulta ao menos um.
    expect(runner(['leases']).definitions.map((item) => item.function.name)).toEqual(['listar_contratos', 'alugueis_em_atraso', 'calcular']);
    expect(runner(['leases']).deniedModules).toContain('Lançamentos');
    expect(runner([]).definitions).toEqual([]);
    expect(runner(['tenants']).definitions.map((item) => item.function.name)).toEqual(['buscar_cadastro', 'calcular']);
    expect(runner(['properties']).definitions.map((item) => item.function.name))
      .toEqual(['buscar_cadastro', 'listar_imoveis', 'patrimonio_imoveis', 'detalhe_imovel', 'valor_atualizado_imovel', 'vencimentos_iptu', 'carteira_agrupada', 'calcular']);
    expect(runner(['financial-reports']).definitions.map((item) => item.function.name)).toEqual(['resumo_financeiro', 'comparar_periodos', 'receita_por_imovel', 'calcular']);
    expect(runner(['financial-cards']).definitions.map((item) => item.function.name)).toEqual(['faturas_cartao', 'calcular']);
    expect(runner(['investments']).definitions.map((item) => item.function.name)).toEqual(['resumo_investimentos', 'calcular']);
    expect(runner(['financial-institutions']).definitions.map((item) => item.function.name)).toEqual(['saldo_contas', 'calcular']);
    expect(runner(['repairs']).definitions.map((item) => item.function.name)).toEqual(['listar_reparos', 'calcular']);
  });

  it('confere a permissão na execução, mesmo que o modelo chame algo fora da lista', async () => {
    const refs = new RefRegistry();
    await expect(runner(['leases']).run('resumo_financeiro', '{"de":"2026-01-01","ate":"2026-01-31"}', refs))
      .resolves.toMatchObject({ status: 'forbidden', llm: { erro: 'sem_permissao' } });
    await expect(runner(['tenants']).run('buscar_cadastro', '{"tipo":"proprietario","termo":"ana"}', refs))
      .resolves.toMatchObject({ status: 'forbidden' });
    await expect(runner(['leases']).run('listar_contratos', 'não é json', refs)).resolves.toMatchObject({ status: 'invalid' });
    await expect(runner(['leases']).run('apagar_tudo', '{}', refs)).resolves.toMatchObject({ status: 'invalid' });
  });

  it('recusa referência que não é desta conversa e período grande demais', async () => {
    const refs = new RefRegistry();
    await expect(runner(['leases']).run('listar_contratos', '{"imovel_ref":"IMV-7"}', refs))
      .resolves.toMatchObject({ status: 'invalid', llm: { erro: 'parametro_invalido' } });
    await expect(runner(['financial-reports']).run('resumo_financeiro', '{"de":"2000-01-01","ate":"2026-01-31"}', refs))
      .resolves.toMatchObject({ status: 'invalid' });
  });
});

describe('ferramenta de cálculo', () => {
  const grounded = new Set([19_901_646, 600]);
  const run = (access: string[], args: object) => runner(access).run('calcular', JSON.stringify(args), new RefRegistry(), grounded);

  it('divide um total já consultado, sem erro de arredondamento', async () => {
    const outcome = await run(['financial-reports'], { operacao: 'dividir', valores: ['R$ 199.016,46', '6'] });
    expect(outcome).toMatchObject({
      status: 'ok',
      llm: { dados: { resultado_formatado: 'R$ 33.169,41', resultado: 33169.41, conta: 'R$ 199.016,46 ÷ 6 = R$ 33.169,41' } },
    });
    expect(outcome.block).toMatchObject({ kind: 'metrics' });
  });

  it('só calcula com valores que apareceram nas consultas ou na pergunta', async () => {
    await expect(run(['financial-reports'], { operacao: 'soma', valores: ['R$ 199.016,46', 'R$ 999.999,00'] }))
      .resolves.toMatchObject({ status: 'invalid', llm: { erro: 'parametro_invalido' } });
    // Quantidade pequena como 2º termo de divisão ou multiplicação vale como constante; em soma não.
    await expect(run(['financial-reports'], { operacao: 'dividir', valores: ['R$ 199.016,46', '7'] })).resolves.toMatchObject({ status: 'ok' });
    await expect(run(['financial-reports'], { operacao: 'multiplicar', valores: ['R$ 199.016,46', '12'] })).resolves.toMatchObject({ status: 'ok' });
    await expect(run(['financial-reports'], { operacao: 'soma', valores: ['R$ 199.016,46', '7'] })).resolves.toMatchObject({ status: 'invalid' });
    await expect(run(['financial-reports'], { operacao: 'dividir', valores: ['7', 'R$ 199.016,46'] })).resolves.toMatchObject({ status: 'invalid' });
  });

  it('recusa conta impossível e valor ilegível, explicando o motivo', async () => {
    await expect(run(['financial-reports'], { operacao: 'dividir', valores: ['R$ 199.016,46', '0'] }))
      .resolves.toMatchObject({ status: 'invalid', llm: { detalhe: 'Divisão por zero.' } });
    await expect(run(['financial-reports'], { operacao: 'soma', valores: ['R$ 199.016,46', 'seis'] }))
      .resolves.toMatchObject({ status: 'invalid', llm: { erro: 'parametro_invalido' } });
    await expect(run(['financial-reports'], { operacao: 'soma', valores: ['R$ 199.016,46'] })).resolves.toMatchObject({ status: 'invalid' });
  });

  it('não vale para quem não consulta nenhum módulo', async () => {
    await expect(run([], { operacao: 'dividir', valores: ['R$ 199.016,46', '6'] })).resolves.toMatchObject({ status: 'forbidden' });
  });
});

describe('limites de uso', () => {
  it('permite uma resposta por vez e limita a rajada', () => {
    resetChatSlots();
    const first = acquireChatSlot('u', 1000);
    expect(acquireChatSlot('u', 1001)).toMatchObject({ error: { code: 'BUSY' } });
    (first as { release(): void }).release();
    for (let i = 1; i < MAX_MESSAGES_PER_MINUTE; i++) (acquireChatSlot('u', 1000 + i) as { release(): void }).release();
    expect(acquireChatSlot('u', 2000)).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect('release' in acquireChatSlot('u', 62_000)).toBe(true);
    expect('release' in acquireChatSlot('outro', 2000)).toBe(true);
  });

  it('aplica as cotas diária e mensal e informa quando libera (horário de São Paulo)', () => {
    const limits = { daily_messages_per_user: 2, daily_tokens_per_user: 100, monthly_cost_cap_micros: 1000 };
    const today = new Date('2026-12-11T00:00:00.000Z');
    const usage = { userMessagesToday: 1, userTokensToday: 10, companyCostThisMonthMicros: 10 };
    expect(checkQuota(limits, usage, today)).toBeNull();
    expect(checkQuota(limits, { ...usage, userMessagesToday: 2 }, today)).toMatchObject({ code: 'QUOTA_EXCEEDED', resetAt: '2026-12-12T03:00:00.000Z' });
    expect(checkQuota(limits, { ...usage, userTokensToday: 100 }, today)?.code).toBe('QUOTA_EXCEEDED');
    expect(checkQuota(limits, { ...usage, companyCostThisMonthMicros: 1000 }, today)?.resetAt).toBe('2027-01-01T03:00:00.000Z');
  });
});
