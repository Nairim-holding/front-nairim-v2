import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('@/infra/config/env', () => ({ env: { DATABASE_URL: 'postgresql://x:x@127.0.0.1:5432/x', NODE_ENV: 'test' } }));

import { summaryChart } from './financial';
import { loadPlanned, plannedForMatch } from './planning';

const base = { subtitle: 'Dezembro/2026', plannedOf: () => null, idle: [], budget: null };
const row = (key: string, label: string, INCOME: number, EXPENSE: number) => ({ key, label, INCOME, EXPENSE });

describe('gráfico do resumo financeiro', () => {
  it('receitas e despesas: rosca de despesas × disponível (exemplo "total de gastos do mês")', () => {
    const chart = summaryChart({
      ...base, groupBy: 'categoria', types: ['INCOME', 'EXPENSE'],
      sorted: [row('a', 'Aluguéis', 1693509, 0), row('b', 'Saúde', 0, 1315327)],
      totals: { INCOME: 1693509, EXPENSE: 1315327 },
    });
    expect(chart?.chart).toEqual({
      type: 'donut',
      format: 'currency',
      slices: [
        { name: 'Despesas', value: 13153.27, tone: 'expense' },
        { name: 'Disponível', value: 3781.82, tone: 'income' },
      ],
      center: { value: 13153.27, label: 'total gasto', format: 'currency' },
    });
  });

  it('despesas por categoria com planejado, incluindo as planejadas sem gasto', () => {
    const chart = summaryChart({
      ...base, groupBy: 'categoria', types: ['EXPENSE'],
      sorted: [row('extra', 'Gastos Extras', 0, 502990), row('saude', 'Saúde', 0, 355239)],
      totals: { INCOME: 0, EXPENSE: 858229 },
      plannedOf: (key) => ({ extra: 200000, saude: 540000 } as Record<string, number>)[key] ?? null,
      idle: [{ label: 'Animais de Estimação', cents: 95000 }],
    });
    expect(chart?.title).toBe('Despesas vs planejado');
    expect(chart?.chart).toMatchObject({
      categories: ['Gastos Extras', 'Saúde', 'Animais de Estimação'],
      series: [{ values: [5029.9, 3552.39, 0], tones: ['alert', null, null] }, { values: [2000, 5400, 950] }],
    });
  });

  it('orçamento de uma subcategoria vira medidor; meses viram colunas', () => {
    const gauge = summaryChart({
      ...base, groupBy: 'categoria', types: ['EXPENSE'], sorted: [row('alim', 'Alimentação', 0, 14891)],
      totals: { INCOME: 0, EXPENSE: 14891 }, budget: { cents: 40000, names: ['Alimentação › Padaria'] },
    });
    expect(gauge).toMatchObject({ title: 'Orçamento: Alimentação › Padaria', chart: { type: 'gauge', percent: 37.2 } });

    const months = summaryChart({
      ...base, groupBy: 'mes', types: ['INCOME', 'EXPENSE'],
      sorted: [row('2026-11', '11/2026', 100, 50), row('2026-12', '12/2026', 200, 80)],
      totals: { INCOME: 300, EXPENSE: 130 },
    });
    expect(months?.chart).toMatchObject({ type: 'bar', orientation: 'vertical', categories: ['11/2026', '12/2026'] });
  });
});

describe('planejado para o assistente', () => {
  const amounts = {
    byCategory: new Map([['alim', 70000]]),
    bySubcategory: new Map([['padaria', 40000]]),
    names: new Map([['alim', 'Alimentação'], ['padaria', 'Alimentação › Padaria']]),
    types: new Map<string, 'INCOME' | 'EXPENSE'>([['alim', 'EXPENSE'], ['padaria', 'EXPENSE']]),
    parents: new Map([['padaria', 'alim']]),
  };

  it('não soma a subcategoria duas vezes quando a categoria também foi encontrada', () => {
    expect(plannedForMatch(amounts, { categoryIds: [], subcategoryIds: ['padaria'] })).toMatchObject({ cents: 40000, names: ['Alimentação › Padaria'] });
    expect(plannedForMatch(amounts, { categoryIds: ['alim'], subcategoryIds: ['padaria'] })).toMatchObject({ cents: 70000, names: ['Alimentação'] });
  });

  it('soma um valor por mês e a categoria inclui as subcategorias; sem permissão não lê', async () => {
    const db = {
      planning: {
        findMany: vi.fn().mockResolvedValue([
          { category_id: 'alim', subcategory_id: null, type: 'FIXED', default_amount: 300, monthly_values: [] },
          { category_id: 'alim', subcategory_id: 'padaria', type: 'VARIABLE', default_amount: null, monthly_values: [{ month: 11, amount: 100 }, { month: 12, amount: 400 }] },
        ]),
      },
      category: {
        findMany: vi.fn().mockResolvedValue([{ id: 'alim', name: 'Alimentação', type: 'EXPENSE', subcategories: [{ id: 'padaria', name: 'Padaria' }] }]),
      },
    };
    const context = { db: db as never, companyId: 'c', can: () => true };
    const december = await loadPlanned(context, '2026-12-01', '2026-12-31');
    expect(december?.bySubcategory.get('padaria')).toBe(40000);
    expect(december?.byCategory.get('alim')).toBe(70000);
    const twoMonths = await loadPlanned(context, '2026-11-01', '2026-12-31');
    expect(twoMonths?.byCategory.get('alim')).toBe(110000);
    expect(await loadPlanned({ ...context, can: () => false }, '2026-12-01', '2026-12-31')).toBeNull();
    db.planning.findMany.mockRejectedValueOnce(Object.assign(new Error('permission denied'), { code: 'P2010' }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadPlanned(context, '2026-12-01', '2026-12-31')).toBeNull();
    warn.mockRestore();
  });
});
