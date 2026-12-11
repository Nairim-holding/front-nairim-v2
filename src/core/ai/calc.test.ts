import { describe, expect, it } from 'vitest';
import { calculate, CalcError, monthsInPeriod, parseAmount, type Amount } from './calc';

const money = (value: number): Amount => ({ value, kind: 'currency' });
const plain = (value: number): Amount => ({ value, kind: 'number' });
const percent = (value: number): Amount => ({ value, kind: 'percent' });

describe('parseAmount', () => {
  it.each([
    ['R$ 1.234,56', { value: 1234.56, kind: 'currency' }],
    ['R$ 199.016,46', { value: 199016.46, kind: 'currency' }],
    ['-R$ 5,00', { value: -5, kind: 'currency' }],
    ['12,5%', { value: 12.5, kind: 'percent' }],
    ['1234', { value: 1234, kind: 'number' }],
    ['1.234', { value: 1234, kind: 'number' }],
    ['3,5', { value: 3.5, kind: 'number' }],
    ['12.5', { value: 12.5, kind: 'number' }],
    ['6', { value: 6, kind: 'number' }],
  ])('lê %s', (text, expected) => {
    expect(parseAmount(text)).toEqual(expected);
  });

  it.each(['', 'abc', 'R$', '1,2,3', '12/06/2026', '1.2.3'])('recusa %j', (text) => {
    expect(parseAmount(text)).toBeNull();
  });
});

describe('monthsInPeriod', () => {
  it.each([
    ['2026-06-11', '2026-12-11', 6],
    ['2026-07-01', '2026-12-31', 6],
    ['2026-02-01', '2026-07-31', 6],
    ['2026-01-01', '2026-12-31', 12],
    ['2026-12-01', '2026-12-31', 1],
    ['2026-10-01', '2026-12-31', 3],
    ['2026-12-01', '2026-12-10', 1],
  ])('%s a %s = %i meses', (from, to, months) => {
    expect(monthsInPeriod(from, to)).toBe(months);
  });
});

describe('calculate', () => {
  it('divide o total dos 6 meses sem erro de arredondamento', () => {
    expect(calculate('dividir', [money(199016.46), plain(6)])).toMatchObject({
      value: 33169.41, kind: 'currency', formatted: 'R$ 33.169,41', expression: 'R$ 199.016,46 ÷ 6 = R$ 33.169,41',
    });
  });

  it('soma em centavos, sem a imprecisão do ponto flutuante', () => {
    expect(calculate('soma', [money(10.1), money(0.2)])).toMatchObject({ value: 10.3, formatted: 'R$ 10,30' });
    expect(calculate('soma', [plain(2), plain(3), plain(4)])).toMatchObject({ value: 9, kind: 'number', formatted: '9' });
  });

  it('média, diferença e percentual', () => {
    expect(calculate('media', [money(100), money(50), money(75)])).toMatchObject({ value: 75, formatted: 'R$ 75,00', expression: 'média de 3 valores = R$ 75,00' });
    expect(calculate('diferenca', [money(1000), money(1250.5)])).toMatchObject({ value: -250.5, formatted: '-R$ 250,50' });
    expect(calculate('percentual', [money(25), money(200)])).toMatchObject({ value: 12.5, kind: 'percent', formatted: '12,5%' });
    expect(calculate('percentual', [plain(1), plain(3)])).toMatchObject({ value: 33.3, formatted: '33,3%' });
  });

  it('multiplica e divide por quantidades, e percentual de um valor', () => {
    expect(calculate('multiplicar', [money(2600), plain(12)])).toMatchObject({ value: 31200, formatted: 'R$ 31.200,00' });
    expect(calculate('multiplicar', [percent(5), money(2600)])).toMatchObject({ value: 130, kind: 'currency' });
    expect(calculate('dividir', [money(100), money(40)])).toMatchObject({ value: 2.5, kind: 'number', formatted: '2,5' });
  });

  it('resume contas com muitos termos', () => {
    const inputs = Array.from({ length: 8 }, () => money(1));
    expect(calculate('soma', inputs).expression).toBe('soma de 8 valores = R$ 8,00');
  });

  it.each([
    ['soma', [money(1)]],
    ['soma', [money(1), plain(2)]],
    ['diferenca', [money(1), money(2), money(3)]],
    ['dividir', [money(1), plain(0)]],
    ['dividir', [plain(1), money(2)]],
    ['percentual', [money(1), money(0)]],
    ['multiplicar', [money(2), money(3)]],
  ] as const)('recusa %s com %j', (operation, inputs) => {
    expect(() => calculate(operation, [...inputs])).toThrow(CalcError);
  });
});
