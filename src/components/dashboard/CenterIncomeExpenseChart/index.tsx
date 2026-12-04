'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import ChartCard from '@/components/dashboard/ChartCard';
import { FINANCIAL_DETAIL_COLUMNS, loadFinancialChartDetails } from '@/components/dashboard/financialChartDetails';
import EchartsSurface from '@/components/dashboard/EchartsSurface';
import { getCenterSummaryAction } from '@/server/actions/center-summary';
import type { CenterSummaryRow } from '@/core/entities/center-summary';
import type { FinancialWidgetProps } from '@/components/dashboard/FinancialDashboardGrid/types';
import { formatCurrency, getThemeTokens } from '@/utils';
import { useTheme } from '@/contexts/ThemeContext';
import { buildCustomTooltipHTML, getCustomEchartsTooltipConfig } from '@/utils/echartsTooltip';

const GRID_TOP = 38;
const GRID_BOTTOM = 20;
const GRID_BOTTOM_WITH_SCROLL = 55;
const CENTER_ROW_HEIGHT = 32;

function CenterChartSurface({ rows, isFullscreen, isLoading }: {
  rows: CenterSummaryRow[];
  isFullscreen: boolean;
  isLoading: boolean;
}) {
  useTheme();
  const { textMuted, borderSoft, borderDefault, bgSubtle } = getThemeTokens();
  const containerRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const hasOverflow = rows.length > 1 && rows.length * CENTER_ROW_HEIGHT > height - GRID_TOP - GRID_BOTTOM;
  const lastVisibleRow = hasOverflow
    ? Math.max(0, Math.floor((height - GRID_TOP - GRID_BOTTOM_WITH_SCROLL) / CENTER_ROW_HEIGHT) - 1)
    : rows.length - 1;

  const buildOption = useCallback((): EChartsOption => ({
    tooltip: {
      confine: true,
      ...getCustomEchartsTooltipConfig(params => {
        const item = Array.isArray(params) ? params[0] : params;
        const row = rows[item.dataIndex];
        return buildCustomTooltipHTML(row?.name ?? '', [
          { label: 'Receitas', value: formatCurrency(row?.income ?? 0), color: '#059669' },
          { label: 'Despesas', value: formatCurrency(row?.expense ?? 0), color: '#dc2626' },
          { label: 'Saldo', value: formatCurrency(row?.balance ?? 0), color: (row?.balance ?? 0) < 0 ? '#dc2626' : '#059669', emphasized: true },
        ]);
      }),
    },
    legend: { top: 0, left: 'center', data: ['Receitas', 'Despesas'], textStyle: { color: textMuted } },
    grid: { left: 12, right: 30, top: GRID_TOP, bottom: hasOverflow ? GRID_BOTTOM_WITH_SCROLL : GRID_BOTTOM, containLabel: true },
    xAxis: { type: 'value', axisLabel: { color: textMuted, formatter: (v: number) => formatCurrency(v) }, splitLine: { lineStyle: { color: borderSoft } } },
    yAxis: {
      type: 'category', inverse: true, data: rows.map(row => row.name),
      axisLabel: { color: textMuted, width: 360, overflow: 'break', lineHeight: 16, margin: 14 },
      axisTick: { show: false }, axisLine: { show: false },
      splitLine: { show: true, interval: 0, lineStyle: { color: borderDefault, width: 1 } },
    },
    dataZoom: hasOverflow ? [{
      type: 'slider', yAxisIndex: 0, right: 0, width: 12,
      startValue: 0, endValue: lastVisibleRow, filterMode: 'filter',
      showDataShadow: false, showDetail: false, brushSelect: false,
      backgroundColor: bgSubtle, borderColor: borderSoft,
      fillerColor: 'rgba(148,163,184,0.18)', handleStyle: { color: textMuted, borderColor: borderSoft },
      moveHandleStyle: { color: textMuted },
    }] : [],
    series: [
      { name: 'Receitas', type: 'bar', data: rows.map(row => row.income), itemStyle: { color: '#059669' }, barMaxWidth: 16, barGap: '25%', barCategoryGap: '35%' },
      { name: 'Despesas', type: 'bar', data: rows.map(row => row.expense), itemStyle: { color: '#dc2626' }, barMaxWidth: 16, barGap: '25%', barCategoryGap: '35%' },
    ],
  }), [rows, hasOverflow, lastVisibleRow, bgSubtle, borderDefault, borderSoft, textMuted]);

  return <div className="h-full w-full overflow-x-auto">
    <div ref={containerRef} className="relative h-full min-w-[760px]">
      <EchartsSurface isFullscreen={isFullscreen} isLoading={isLoading || height === 0} buildOption={buildOption} />
    </div>
  </div>;
}

export default function CenterIncomeExpenseChart({ startDate, endDate, filters }: FinancialWidgetProps) {
  const queryKey = JSON.stringify([startDate, endDate, filters]);
  const [result, setResult] = useState<{ key: string; rows: CenterSummaryRow[]; error: string } | null>(null);
  const loading = result?.key !== queryKey;
  const rows = loading ? [] : result.rows;
  const error = loading ? '' : result.error;
  useEffect(() => {
    let cancelled = false;
    getCenterSummaryAction({ ...filters, startDate, endDate, regime: filters?.regime ?? 'caixa' }).then(result => {
      if (cancelled) return;
      setResult({ key: queryKey, rows: result.ok ? result.data : [], error: result.ok ? '' : result.error });
    }).catch(() => { if (!cancelled) setResult({ key: queryKey, rows: [], error: 'Não foi possível carregar o gráfico' }); });
    return () => { cancelled = true; };
  }, [startDate, endDate, filters, queryKey]);
  return <ChartCard title="Receitas e despesas por centro" subtitle={`${filters?.regime === 'competencia' ? 'Por competência' : 'Por data efetiva'}, sem transferências`} detailData={rows} detailColumns={[
    { key: 'name', label: 'Centro' }, { key: 'income', label: 'Receitas', format: formatCurrency, summable: true },
    { key: 'expense', label: 'Despesas', format: formatCurrency, summable: true },
    { key: 'balance', label: 'Saldo', format: formatCurrency, summable: true },
  ]} pointDetailColumns={FINANCIAL_DETAIL_COLUMNS} loadDetailForPoint={point => {
    const row = rows[point.dataIndex];
    if (!row) return Promise.resolve([]);
    return loadFinancialChartDetails({
      source: 'transactions', startDate, endDate, centerIds: row.centerIds,
      type: point.seriesName === 'Receitas' ? 'INCOME' : 'EXPENSE',
      status: filters?.status === 'COMPLETED' || filters?.status === 'PENDING' ? filters.status : undefined,
    }, filters);
  }}>{({ isFullscreen }) => error ? <div role="alert" className="p-4 text-sm text-red-600">{error}</div> : !loading && !rows.length ? <div className="p-8 text-sm text-content-muted">Sem lançamentos no período.</div> : <CenterChartSurface rows={rows} isFullscreen={isFullscreen} isLoading={loading} />}</ChartCard>;
}
