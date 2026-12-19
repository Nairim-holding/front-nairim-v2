/**
 * Gráficos do assistente. São montados no SERVIDOR com os números da própria
 * consulta, como as tabelas: o modelo nunca escreve um gráfico nem um valor
 * dele. Funções puras, que devolvem o bloco ou `null` quando um gráfico não
 * acrescenta nada (ex.: uma barra só).
 *
 * Camada: core.
 */
import { formatBRL, formatPercentBR } from './format';
import type { ChartSeries, ChartTone, ColumnFormat, DataBlock, SourceRef } from './types';

export type ChartBlock = Omit<Extract<DataBlock, { kind: 'chart' }>, 'id' | 'source'> & { source?: SourceRef };

/** Barras demais viram ruído no painel do chat; a tabela traz o restante. */
export const MAX_BARS = 10;

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const br = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

/** "Dezembro/2026" (mês inteiro ou parte dele), "2026" (ano inteiro) ou "01/12/2026 a 15/01/2027". */
export function periodTitle(from: string, to: string): string {
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number);
  const [toYear, toMonth, toDay] = to.split('-').map(Number);
  if (fromYear === toYear && fromMonth === 1 && fromDay === 1 && toMonth === 12 && toDay === 31) return String(fromYear);
  if (fromYear === toYear && fromMonth === toMonth && fromDay === 1) {
    const month = `${MONTHS[fromMonth - 1]}/${fromYear}`;
    return toDay === lastDay(toYear, toMonth) ? month : `${month} (até ${br(to)})`;
  }
  return `${br(from)} a ${br(to)}`;
}

/** Percentual com uma casa (251; 37,2). Sem base, 0. */
export const percentOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

export interface RankItem {
  label: string;
  value: number;
  /** Planejado do item; `null`/ausente = sem planejamento. */
  planned?: number | null;
}

/**
 * Ranking em barras horizontais, na ordem recebida. Com planejado, ganha a
 * série do planejado e a barra fica em alerta quando o realizado passa dele.
 * Valor negativo (saldo) também fica em alerta.
 */
export function rankingChart(input: {
  title: string;
  subtitle?: string;
  format?: ColumnFormat;
  valueName: string;
  tone: ChartTone;
  items: RankItem[];
  max?: number;
}): ChartBlock | null {
  const items = input.items.slice(0, input.max ?? MAX_BARS);
  const planned = items.some((item) => (item.planned ?? 0) > 0);
  if (items.length < 2 && !planned) return null;
  const main: ChartSeries = {
    name: input.valueName,
    tone: input.tone,
    values: items.map((item) => item.value),
    tones: items.map((item) => (item.value < 0 || (planned && item.planned != null && item.value > item.planned) ? 'alert' : null)),
    ...(planned ? { notes: items.map((item) => (item.planned ? formatPercentBR(percentOf(item.value, item.planned)) : null)) } : {}),
  };
  const series = planned
    ? [main, { name: 'Planejado', tone: 'muted' as const, values: items.map((item) => item.planned ?? 0) }]
    : [main];
  return {
    kind: 'chart',
    title: input.title,
    ...(input.subtitle ? { subtitle: input.subtitle } : {}),
    chart: { type: 'bar', orientation: 'horizontal', format: input.format ?? 'currency', categories: items.map((item) => item.label), series },
  };
}

/** Barras de uma ou mais séries (colunas por mês, receitas × despesas por grupo); precisa de ao menos duas. */
export function barChart(input: {
  title: string;
  subtitle?: string;
  format?: ColumnFormat;
  orientation?: 'horizontal' | 'vertical';
  categories: string[];
  series: ChartSeries[];
}): ChartBlock | null {
  if (input.categories.length < 2 || !input.series.length) return null;
  return {
    kind: 'chart',
    title: input.title,
    ...(input.subtitle ? { subtitle: input.subtitle } : {}),
    chart: {
      type: 'bar', orientation: input.orientation ?? 'vertical', format: input.format ?? 'currency',
      categories: input.categories, series: input.series,
    },
  };
}

/** Partes de um todo. Fatias zeradas saem; com menos de duas não há o que comparar. */
export function donutChart(input: {
  title: string;
  subtitle?: string;
  format?: ColumnFormat;
  slices: { name: string; value: number; tone: ChartTone }[];
  center?: { value: number; label: string; format: ColumnFormat };
}): ChartBlock | null {
  const slices = input.slices.filter((slice) => slice.value > 0);
  if (slices.length < 2) return null;
  return {
    kind: 'chart',
    title: input.title,
    ...(input.subtitle ? { subtitle: input.subtitle } : {}),
    chart: { type: 'donut', format: input.format ?? 'currency', slices, ...(input.center ? { center: input.center } : {}) },
  };
}

/** Quanto do orçamento já foi usado. Sem planejado, não há gráfico. */
export function budgetGauge(input: { title: string; subtitle?: string; used: number; planned: number; tone: ChartTone }): ChartBlock | null {
  if (!(input.planned > 0)) return null;
  const percent = percentOf(input.used, input.planned);
  return {
    kind: 'chart',
    title: input.title,
    ...(input.subtitle ? { subtitle: input.subtitle } : {}),
    chart: {
      type: 'gauge',
      percent,
      label: 'utilizado',
      detail: `${formatBRL(input.used)} de ${formatBRL(input.planned)}`,
      tone: percent > 100 ? 'alert' : input.tone,
    },
  };
}
