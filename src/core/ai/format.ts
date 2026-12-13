/**
 * Formatação dos valores enviados ao modelo. O modelo copia estes textos sem
 * fazer contas; por isso o espaço é comum (o `Intl` usa espaço não separável).
 *
 * Camada: core.
 */

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatBRL(value: number): string {
  return BRL.format(value).replace(/ /g, ' ');
}

export function formatPercentBR(value: number): string {
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

/** Datas de colunas DATE chegam como meia-noite UTC. */
export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function formatDateBR(date: Date | string): string {
  const [year, month, day] = (typeof date === 'string' ? date : isoDate(date)).slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

/** Soma em centavos, para não acumular erro de ponto flutuante. */
export function sumMoney(values: number[]): number {
  return values.reduce((total, value) => total + Math.round(value * 100), 0) / 100;
}
