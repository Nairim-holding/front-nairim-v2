/**
 * Planejado de um item do Planejamento e controle. Usado pelo Resumo/tela de
 * Planejamento (`PrismaPlanningsRepository`) e pelo assistente de IA, para os
 * dois mostrarem o mesmo número.
 *
 * Camada: core (puro).
 */

export interface PlannedSource {
  type: string;
  default_amount: unknown;
  monthly_values: Array<{ month: number; amount: unknown }>;
}

export type MonthRef = { month: number; year: number };

/** Meses-calendário de `from` a `to` (AAAA-MM-DD), inclusive, sem fuso nem estouro de dia. */
export function monthsBetween(from: string, to: string): MonthRef[] {
  const months: MonthRef[] = [];
  const [endYear, endMonth] = to.split('-').map(Number);
  let [year, month] = from.split('-').map(Number);
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push({ month, year });
    month++;
    if (month > 12) { month = 1; year++; }
  }
  return months;
}

/**
 * `overPeriod = true` (gráficos do Resumo e assistente): soma um valor por mês
 * do recorte — espelha o realizado, que soma os lançamentos de todos os meses.
 *  - FIXED: `default_amount` em cada mês (12 meses => 12x o valor mensal).
 *  - VARIABLE: o valor gravado de cada mês-calendário; mês sem registro = 0.
 *    `monthly_values` não tem ano, então Jan/25 e Jan/26 usam ambos Janeiro.
 *
 * `overPeriod = false` (tela de Planejamento): valor de um único mês — FIXED usa
 * `default_amount` e VARIABLE o mês corrente do relógio.
 */
export function sumPlannedOverMonths(planning: PlannedSource | undefined, months: MonthRef[], overPeriod: boolean): number {
  if (!planning) return 0;

  if (!overPeriod) {
    if (planning.type === 'FIXED') return Number(planning.default_amount ?? 0);
    if (planning.type === 'VARIABLE') {
      const currentMonth = new Date().getMonth() + 1;
      const mv = planning.monthly_values.find((m) => m.month === currentMonth);
      return Number(mv?.amount ?? 0);
    }
    return 0;
  }

  if (planning.type === 'FIXED') return Number(planning.default_amount ?? 0) * months.length;

  if (planning.type === 'VARIABLE') {
    let total = 0;
    for (const { month } of months) {
      const mv = planning.monthly_values.find((m) => m.month === month);
      total += Number(mv?.amount ?? 0);
    }
    return total;
  }

  return 0;
}
