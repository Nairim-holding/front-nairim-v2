'use client';

/**
 * Gráfico de uma resposta do assistente. Os números vêm do servidor (mesmos da
 * tabela), nunca do modelo. Cores do tema (`getThemeTokens`), para o branding
 * e o modo escuro valerem; textos do banco só em canvas ou no tooltip padrão
 * do ECharts, que escapa HTML.
 *
 * Carregado sob demanda (`next/dynamic` no DataBlockView): o ECharts não pesa
 * no painel do chat enquanto nenhuma resposta tem gráfico.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, GaugeChart, PieChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import { formatBRL, formatPercentBR } from '@/core/ai/format';
import type { ChartSpec, ChartTone, ColumnFormat, DataBlock } from '@/core/ai/types';
import { getThemeTokens, type ThemeTokens } from '@/utils/getThemeTokens';

echarts.use([BarChart, PieChart, GaugeChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

type ChartBlock = Extract<DataBlock, { kind: 'chart' }>;

const COMPACT = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });

/** Valor completo: tooltip e leitor de tela. */
export function fullValue(value: number, format: ColumnFormat): string {
  if (format === 'currency') return formatBRL(value);
  if (format === 'percent') return formatPercentBR(value);
  return value.toLocaleString('pt-BR');
}

/** Valor curto para caber ao lado da barra ("R$ 5 mil"). */
export function shortValue(value: number, format: ColumnFormat): string {
  if (format === 'currency') return Math.abs(value) >= 1000 ? `R$ ${COMPACT.format(value)}` : formatBRL(value);
  if (format === 'percent') return formatPercentBR(value);
  return Math.abs(value) >= 10_000 ? COMPACT.format(value) : value.toLocaleString('pt-BR');
}

function palette(tokens: ThemeTokens): Record<Exclude<ChartTone, 'series'>, string> {
  return {
    income: tokens.success,
    expense: tokens.chartSeries[0],
    alert: tokens.error,
    muted: tokens.borderDefault,
    neutral: tokens.chartSeries[3],
  };
}

const colorOf = (tokens: ThemeTokens, tone: ChartTone, index: number) =>
  (tone === 'series' ? tokens.chartSeries[index % tokens.chartSeries.length] : palette(tokens)[tone]);

/** Altura pelo conteúdo: barras horizontais crescem com os itens. */
export function chartHeight(chart: ChartSpec): number {
  if (chart.type === 'gauge') return 170;
  if (chart.type === 'donut') return 230;
  if (chart.orientation === 'vertical') return 220;
  const perItem = chart.series.length * 18 + 14;
  return Math.max(140, chart.categories.length * perItem + (chart.series.length > 1 ? 70 : 40));
}

function buildOption(chart: ChartSpec, tokens: ThemeTokens, animate: boolean): EChartsCoreOption {
  const text = { color: tokens.textSecondary, fontSize: 11, fontFamily: 'inherit' };
  const base = {
    animation: animate,
    textStyle: { fontFamily: 'inherit' },
    tooltip: {
      confine: true,
      backgroundColor: tokens.bgSurface,
      borderColor: tokens.borderSoft,
      textStyle: { color: tokens.textPrimary, fontSize: 12 },
    },
  };

  if (chart.type === 'gauge') {
    const color = colorOf(tokens, chart.tone, 0);
    return {
      ...base,
      tooltip: { show: false },
      series: [{
        type: 'gauge',
        startAngle: 180,
        endAngle: 0,
        min: 0,
        max: 100,
        radius: '150%',
        center: ['50%', '92%'],
        progress: { show: true, width: 22, roundCap: false, itemStyle: { color } },
        axisLine: { lineStyle: { width: 22, color: [[1, tokens.borderSoft]] } },
        pointer: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        anchor: { show: false },
        title: { show: false },
        detail: { show: false },
        data: [{ value: Math.min(chart.percent, 100), name: chart.label }],
      }],
    };
  }

  if (chart.type === 'donut') {
    return {
      ...base,
      tooltip: { ...base.tooltip, trigger: 'item', valueFormatter: (value: unknown) => fullValue(Number(value), chart.format) },
      legend: { bottom: 0, icon: 'circle', itemWidth: 10, itemHeight: 10, textStyle: text },
      series: [{
        type: 'pie',
        radius: ['52%', '78%'],
        center: ['50%', '44%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: tokens.bgSurface, borderWidth: 2 },
        label: { show: false },
        data: chart.slices.map((slice, index) => ({
          name: slice.name,
          value: slice.value,
          itemStyle: { color: colorOf(tokens, slice.tone, index) },
        })),
      }],
    };
  }

  const horizontal = chart.orientation === 'horizontal';
  // Na horizontal cada barra já traz o valor; a escala no eixo só embolaria no painel estreito.
  const valueAxis = {
    type: 'value',
    splitNumber: 3,
    axisLabel: horizontal
      ? { show: false }
      : { ...text, hideOverlap: true, formatter: (value: number) => shortValue(value, chart.format) },
    splitLine: { lineStyle: { color: tokens.borderSoft } },
  };
  const categoryAxis = {
    type: 'category',
    data: chart.categories,
    inverse: horizontal,
    axisTick: { show: false },
    axisLine: { lineStyle: { color: tokens.borderDefault } },
    axisLabel: { ...text, width: horizontal ? 110 : 70, overflow: 'truncate', interval: 0, hideOverlap: !horizontal },
  };
  return {
    ...base,
    tooltip: {
      ...base.tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (value: unknown) => fullValue(Number(value), chart.format),
    },
    ...(chart.series.length > 1 ? { legend: { bottom: 0, icon: 'circle', itemWidth: 10, itemHeight: 10, textStyle: text } } : {}),
    grid: { left: 4, right: horizontal ? 64 : 8, top: 8, bottom: chart.series.length > 1 ? 30 : 4, containLabel: true },
    xAxis: horizontal ? valueAxis : categoryAxis,
    yAxis: horizontal ? categoryAxis : valueAxis,
    series: chart.series.map((series, seriesIndex) => {
      const color = colorOf(tokens, series.tone, seriesIndex);
      return {
        type: 'bar',
        name: series.name,
        barMaxWidth: horizontal ? 14 : 28,
        barGap: '20%',
        itemStyle: { color, borderRadius: horizontal ? [0, 3, 3, 0] : [3, 3, 0, 0] },
        label: {
          show: horizontal,
          position: 'right',
          color: tokens.textPrimary,
          fontSize: 10,
          formatter: (params: { value: number; dataIndex: number }) => {
            const note = series.notes?.[params.dataIndex];
            return shortValue(params.value, chart.format) + (note ? ` (${note})` : '');
          },
        },
        data: series.values.map((value, index) => {
          const tone = series.tones?.[index];
          return tone ? { value, itemStyle: { color: colorOf(tokens, tone, index) } } : value;
        }),
      };
    }),
  };
}

/** Os mesmos números em texto, para leitor de tela. */
function describe(chart: ChartSpec): string[] {
  if (chart.type === 'gauge') return [`${formatPercentBR(chart.percent)} ${chart.label}: ${chart.detail}`];
  if (chart.type === 'donut') return chart.slices.map((slice) => `${slice.name}: ${fullValue(slice.value, chart.format)}`);
  return chart.categories.map((category, index) => `${category}: ${chart.series
    .map((series) => `${series.name} ${fullValue(series.values[index], chart.format)}${series.notes?.[index] ? ` (${series.notes[index]})` : ''}`)
    .join(', ')}`);
}

/**
 * Muda quando o tema muda (classe `dark` no body ou cores da marca da empresa),
 * para o gráfico ser redesenhado com as novas cores. Não depende do provider.
 */
function readThemeSignature() {
  const tokens = getThemeTokens();
  return [tokens.bgSurface, tokens.textPrimary, tokens.brandPrimary, ...tokens.chartSeries].join('|');
}

function useThemeSignature() {
  const [signature, setSignature] = useState(readThemeSignature);
  useEffect(() => {
    const observer = new MutationObserver(() => setSignature(readThemeSignature()));
    for (const target of [document.documentElement, document.body]) {
      observer.observe(target, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    }
    return () => observer.disconnect();
  }, []);
  return signature;
}

export default function ChartBlockView({ block }: { block: ChartBlock }) {
  const container = useRef<HTMLDivElement>(null);
  const theme = useThemeSignature();
  const { chart } = block;
  const height = chartHeight(chart);
  const lines = useMemo(() => describe(chart), [chart]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const instance = echarts.init(element, undefined, { renderer: 'canvas' });
    instance.setOption(buildOption(chart, getThemeTokens(), animate));
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.dispose();
    };
  }, [chart, theme]);

  const center = chart.type === 'donut' ? chart.center : undefined;
  return (
    <div className="rounded-xl border border-ui-border-soft bg-surface p-3">
      <p className="text-center text-sm font-semibold text-content">{block.title}</p>
      {block.subtitle && <p className="text-center text-xs text-content-muted">{block.subtitle}</p>}
      <div className="relative mt-2" style={{ height }}>
        <div ref={container} aria-hidden="true" className="absolute inset-0" />
        {center && (
          <div className="pointer-events-none absolute inset-x-0 flex flex-col items-center" style={{ top: `calc(44% - 1.1rem)` }}>
            <span className="text-base font-bold text-content">{shortValue(center.value, center.format)}</span>
            <span className="text-xs text-content-muted">{center.label}</span>
          </div>
        )}
        {chart.type === 'gauge' && (
          <div className="pointer-events-none absolute inset-x-0 bottom-1 flex flex-col items-center">
            <span className="text-2xl font-bold text-content">{formatPercentBR(chart.percent)}</span>
            <span className="text-xs text-content-muted">{chart.label}</span>
            <span className="text-xs text-content-secondary">{chart.detail}</span>
          </div>
        )}
      </div>
      <ul className="sr-only">
        {lines.map((line, index) => <li key={index}>{line}</li>)}
      </ul>
    </div>
  );
}
