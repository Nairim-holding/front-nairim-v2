import { describe, expect, it } from 'vitest';
import { barChart, budgetGauge, donutChart, periodTitle, rankingChart } from './charts';

describe('gráficos do assistente', () => {
  it('nomeia o período como o cliente fala', () => {
    expect(periodTitle('2026-12-01', '2026-12-31')).toBe('Dezembro/2026');
    expect(periodTitle('2026-12-01', '2026-12-19')).toBe('Dezembro/2026 (até 19/12/2026)');
    expect(periodTitle('2026-01-01', '2026-12-31')).toBe('2026');
    expect(periodTitle('2026-11-15', '2026-12-14')).toBe('15/11/2026 a 14/12/2026');
  });

  it('compara gasto e planejado e marca o que estourou (exemplo do documento 58)', () => {
    const chart = rankingChart({
      title: 'Despesas vs planejado',
      valueName: 'Gasto',
      tone: 'expense',
      items: [
        { label: 'Gastos Extras', value: 5029.9, planned: 2000 },
        { label: 'Saúde', value: 3552.39, planned: 5400 },
        { label: 'Sem categoria', value: 199.8, planned: null },
        { label: 'Animais de Estimação', value: 0, planned: 950 },
      ],
    });
    expect(chart?.chart).toMatchObject({
      type: 'bar',
      orientation: 'horizontal',
      categories: ['Gastos Extras', 'Saúde', 'Sem categoria', 'Animais de Estimação'],
      series: [
        { name: 'Gasto', tones: ['alert', null, null, null], notes: ['251,5%', '65,8%', null, '0%'] },
        { name: 'Planejado', tone: 'muted', values: [2000, 5400, 0, 950] },
      ],
    });
  });

  it('não desenha ranking de um item só, nem fatia zerada', () => {
    expect(rankingChart({ title: 'x', valueName: 'Gasto', tone: 'expense', items: [{ label: 'A', value: 10 }] })).toBeNull();
    expect(donutChart({ title: 'x', slices: [{ name: 'A', value: 10, tone: 'income' }, { name: 'B', value: 0, tone: 'expense' }] })).toBeNull();
    expect(barChart({ title: 'x', categories: ['12/2026'], series: [{ name: 'Despesas', tone: 'expense', values: [1] }] })).toBeNull();
  });

  it('saldo negativo fica em alerta', () => {
    const chart = rankingChart({
      title: 'Saldo', valueName: 'Saldo', tone: 'income',
      items: [{ label: 'BB', value: 100 }, { label: 'Caixa', value: -50 }],
    });
    expect(chart?.chart.type === 'bar' && chart.chart.series[0].tones).toEqual([null, 'alert']);
  });

  it('mostra o orçamento usado (exemplo da padaria)', () => {
    expect(budgetGauge({ title: 'Orçamento', used: 148.91, planned: 400, tone: 'expense' })?.chart).toEqual({
      type: 'gauge', percent: 37.2, label: 'utilizado', detail: 'R$ 148,91 de R$ 400,00', tone: 'expense',
    });
    expect(budgetGauge({ title: 'Orçamento', used: 500, planned: 400, tone: 'expense' })?.chart).toMatchObject({ percent: 125, tone: 'alert' });
    expect(budgetGauge({ title: 'Orçamento', used: 500, planned: 0, tone: 'expense' })).toBeNull();
  });
});
