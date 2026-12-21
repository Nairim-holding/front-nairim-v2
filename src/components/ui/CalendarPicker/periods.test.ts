import { expect, it } from 'vitest';
import { inclusiveDays, maskDate, parseDateInput, presetRange } from './periods';

it.each([
  ['Hoje', '2026-12-21', '2026-12-21', 1],
  ['Últimos 7 dias', '2026-12-15', '2026-12-21', 7],
  ['Últimos 15 dias', '2026-12-07', '2026-12-21', 15],
  ['Últimos 30 dias', '2026-11-22', '2026-12-21', 30],
  ['Último mês', '2026-11-01', '2026-11-30', 30],
  ['Este mês', '2026-12-01', '2026-12-31', 31],
  ['Próximo mês', '2027-01-01', '2027-01-31', 31],
  ['Este ano', '2026-01-01', '2026-12-31', 365],
] as const)('%s conta as duas bordas do período', (preset, from, to, days) => {
  const range = presetRange(preset, new Date(2026, 11, 21, 23, 45));
  expect(range).toEqual({ from, to });
  expect(inclusiveDays(range)).toBe(days);
});

it('valida datas digitadas, intervalos invertidos e ano bissexto', () => {
  expect(parseDateInput(maskDate('29022024'))).toBe('2024-02-29');
  expect(parseDateInput('29/02/2026')).toBe('');
  expect(parseDateInput('01/10/20')).toBe('');
  expect(inclusiveDays({ from: '2026-12-21', to: '2026-12-20' })).toBe(0);
  expect(presetRange('Último mês', new Date(2024, 2, 31)).to).toBe('2024-02-29');
});
