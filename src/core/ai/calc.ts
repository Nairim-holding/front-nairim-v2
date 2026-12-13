/**
 * Contas do assistente, feitas em código: o modelo nunca soma, divide nem
 * arredonda. Entra só com valores que já vieram das consultas da conversa.
 *
 * Camada: core (funções puras).
 */
import { formatBRL, formatPercentBR } from './format';

export type AmountKind = 'currency' | 'percent' | 'number';

export interface Amount {
  value: number;
  kind: AmountKind;
}

export type Operation = 'soma' | 'media' | 'diferenca' | 'percentual' | 'dividir' | 'multiplicar';

export const OPERATIONS: readonly Operation[] = ['soma', 'media', 'diferenca', 'percentual', 'dividir', 'multiplicar'];

export interface CalcResult {
  value: number;
  kind: AmountKind;
  formatted: string;
  /** Conta por extenso, ex.: "R$ 100,00 ÷ 4 = R$ 25,00". */
  expression: string;
}

/** Conta impossível ou mal formada: a mensagem volta para o modelo corrigir. */
export class CalcError extends Error {}

const DAYS_PER_MONTH = 365.25 / 12;
const DAY_MS = 86_400_000;

/**
 * Quantos meses tem um período (datas AAAA-MM-DD, extremos incluídos), para
 * dividir um total em média mensal. "11/06 a 11/12" vale 6; um ano inteiro, 12.
 */
export function monthsInPeriod(from: string, to: string): number {
  const days = (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS + 1;
  return Math.max(1, Math.round(days / DAYS_PER_MONTH));
}

/** Lê "R$ 1.234,56", "12,5%", "1234" ou "1.234" (ponto como milhar, vírgula como decimal). */
export function parseAmount(text: string): Amount | null {
  const raw = text.replace(/\s/g, '');
  const kind: AmountKind = /R\$/i.test(raw) ? 'currency' : raw.endsWith('%') ? 'percent' : 'number';
  const body = raw.replace(/R\$/gi, '').replace(/%$/, '');
  let normalized: string;
  if (/^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(body)) normalized = body.replace(/\./g, '').replace(',', '.');
  else if (/^[-+]?\d+(,\d+)?$/.test(body)) normalized = body.replace(',', '.');
  else if (/^[-+]?\d+(\.\d+)?$/.test(body)) normalized = body;
  else return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? { value, kind } : null;
}

export function formatAmount(value: number, kind: AmountKind): string {
  if (kind === 'currency') return formatBRL(value);
  if (kind === 'percent') return formatPercentBR(value);
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

const cents = (value: number) => Math.round(value * 100);
const round1 = (value: number) => Math.round(value * 10) / 10;

function commonKind(inputs: Amount[]): AmountKind {
  const kind = inputs[0].kind;
  if (inputs.some((input) => input.kind !== kind)) {
    throw new CalcError('Não misture valores em reais, percentuais e quantidades na mesma conta.');
  }
  return kind;
}

function requireCount(inputs: Amount[], operation: Operation): void {
  const exact = operation === 'diferenca' || operation === 'percentual' || operation === 'dividir' || operation === 'multiplicar';
  if (exact && inputs.length !== 2) throw new CalcError('Esta conta usa exatamente 2 valores.');
  if (!exact && inputs.length < 2) throw new CalcError('Informe pelo menos 2 valores.');
}

function compute(operation: Operation, inputs: Amount[]): { value: number; kind: AmountKind } {
  requireCount(inputs, operation);
  const [first, second] = inputs;

  if (operation === 'soma' || operation === 'media' || operation === 'diferenca') {
    const kind = commonKind(inputs);
    const sum = inputs.reduce((total, input) => total + cents(input.value), 0);
    if (operation === 'soma') return { value: sum / 100, kind };
    if (operation === 'media') return { value: Math.round(sum / inputs.length) / 100, kind };
    return { value: (cents(first.value) - cents(second.value)) / 100, kind };
  }

  if (operation === 'percentual') {
    commonKind(inputs);
    if (second.value === 0) throw new CalcError('Divisão por zero.');
    return { value: round1((first.value / second.value) * 100), kind: 'percent' };
  }

  if (operation === 'dividir') {
    if (second.value === 0) throw new CalcError('Divisão por zero.');
    if (first.kind === 'number' && second.kind !== 'number') throw new CalcError('Não dá para dividir uma quantidade por um valor em reais ou percentual.');
    if (second.kind === 'number') return { value: Math.round(cents(first.value) / second.value) / 100, kind: first.kind };
    if (first.kind !== second.kind) throw new CalcError('Não misture valores em reais, percentuais e quantidades na mesma conta.');
    return { value: Math.round((first.value / second.value) * 100) / 100, kind: 'number' };
  }

  // multiplicar
  const kinds = new Set([first.kind, second.kind]);
  if (kinds.has('percent') && kinds.has('currency')) {
    const money = first.kind === 'currency' ? first : second;
    const percent = first.kind === 'percent' ? first : second;
    return { value: Math.round((cents(money.value) * percent.value) / 100) / 100, kind: 'currency' };
  }
  if (first.kind !== 'number' && second.kind !== 'number') throw new CalcError('Não dá para multiplicar dois valores do mesmo tipo.');
  const kind = first.kind === 'number' ? second.kind : first.kind;
  return { value: Math.round(cents(first.value) * second.value) / 100, kind };
}

const SYMBOL: Record<Operation, string> = { soma: '+', media: '+', diferenca: '−', percentual: '÷', dividir: '÷', multiplicar: '×' };
const MAX_TERMS_SHOWN = 6;

export function calculate(operation: Operation, inputs: Amount[]): CalcResult {
  const { value, kind } = compute(operation, inputs);
  const shown = inputs.map((input) => formatAmount(input.value, input.kind));
  const formatted = formatAmount(value, kind);
  let expression: string;
  if (operation === 'media') {
    expression = `média de ${inputs.length} valores = ${formatted}`;
  } else if (inputs.length > MAX_TERMS_SHOWN) {
    expression = `soma de ${inputs.length} valores = ${formatted}`;
  } else if (operation === 'percentual') {
    expression = `${shown[0]} ÷ ${shown[1]} × 100 = ${formatted}`;
  } else {
    expression = `${shown.join(` ${SYMBOL[operation]} `)} = ${formatted}`;
  }
  return { value, kind, formatted, expression };
}
