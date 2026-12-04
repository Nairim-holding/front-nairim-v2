'use client';

import { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, FileText, Printer, Settings2 } from 'lucide-react';
import Section from '@/components/layout/PageSection';
import { ReportingCompaniesProvider, ReportingCompanyFilter, useReportingCompanies } from '@/components/reports/ReportingCompanies';
import ColumnCustomizer from '@/components/table/ColumnCustomizer';
import { useAuth, useMessageContext } from '@/contexts';
import { usePermissions } from '@/contexts/PermissionsContext';
import type { ColumnPreferences } from '@/core/entities/user-preferences';
import { exportTableToExcel, exportTableToPDF, printReportElement } from '@/lib/reports/exportHelpers';
import { getOverdueLeaseReportAction } from '@/server/actions/lease-report';
import { getColumnPreferencesAction, saveColumnPreferencesAction } from '@/server/actions/user-preferences';
import type { ColumnDef } from '@/types/types';
import { formatCurrency, formatDate } from '@/utils/formatters';
import LeaseReportsShell from '../_components/LeaseReportsShell';

type Report = Extract<Awaited<ReturnType<typeof getOverdueLeaseReportAction>>, { ok: true }>['data'];
type ReportRow = Report['rows'][number];
type ReportColumn = ColumnDef & {
  field: Exclude<keyof ReportRow, 'id'>;
  format?: (row: ReportRow) => string;
};
type ReportColumnPreferences = Pick<ColumnPreferences, 'columnOrder' | 'visibleColumns'>;

const COLUMNS_RESOURCE = 'lease-overdue-report';
const COLUMNS: ReportColumn[] = [
  { field: 'agency', label: 'Imobiliária' },
  { field: 'property', label: 'Imóvel' },
  { field: 'reference', label: 'Mês/Ano' },
  { field: 'contract', label: 'Contrato' },
  { field: 'tenant', label: 'Locatário' },
  { field: 'dueDate', label: 'Vencimento', format: row => formatDate(row.dueDate) },
  { field: 'daysOverdue', label: 'Dias em atraso' },
  { field: 'amount', label: 'Valor', format: row => formatCurrency(row.amount) },
  { field: 'description', label: 'Descrição' },
];
const COLUMNS_BY_FIELD = new Map<string, ReportColumn>(COLUMNS.map(column => [column.field, column]));
const DEFAULT_ORDER = COLUMNS.map(column => column.field);
const DEFAULT_PREFERENCES: ReportColumnPreferences = { columnOrder: DEFAULT_ORDER, visibleColumns: DEFAULT_ORDER };

function resolvePreferences(saved: ReportColumnPreferences): ReportColumnPreferences {
  const knownOrder = saved.columnOrder.filter(field => COLUMNS_BY_FIELD.has(field));
  if (knownOrder.length === 0) return DEFAULT_PREFERENCES;

  const visible = saved.visibleColumns.filter(field => COLUMNS_BY_FIELD.has(field));
  const added = DEFAULT_ORDER.filter(field => !knownOrder.includes(field));
  return {
    columnOrder: [...new Set([...knownOrder, ...added])],
    visibleColumns: [...new Set([...visible, ...added])],
  };
}

const today = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const EXPORT_FORMATS = [
  ['excel', FileSpreadsheet, 'Exportar Excel'],
  ['pdf', FileText, 'Exportar PDF'],
  ['print', Printer, 'Imprimir'],
] as const;

export default function Content() {
  return <ReportingCompaniesProvider><ReportContent /></ReportingCompaniesProvider>;
}

function ReportContent() {
  const { companyIds, companies } = useReportingCompanies();
  const { user } = useAuth();
  const { can } = usePermissions();
  const { showMessage } = useMessageContext();
  const [asOf, setAsOf] = useState(today);
  const [generated, setGenerated] = useState<{ key: string; data: Report } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = JSON.stringify([asOf, companyIds]);
  const report = generated?.key === key ? generated.data : null;

  const [preferences, setPreferences] = useState<ReportColumnPreferences | null>(null);
  const [columnDraft, setColumnDraft] = useState<ReportColumnPreferences | null>(null);
  const [savingColumns, setSavingColumns] = useState(false);
  const savedPreferences = useRef<ReportColumnPreferences>(DEFAULT_PREFERENCES);
  const tableRef = useRef<HTMLTableElement>(null);

  useEffect(() => {
    let canceled = false;
    async function loadPreferences() {
      const result = await getColumnPreferencesAction(COLUMNS_RESOURCE).catch(() => null);
      if (canceled) return;
      const loaded = result?.ok ? resolvePreferences(result.data) : DEFAULT_PREFERENCES;
      savedPreferences.current = loaded;
      setPreferences(loaded);
    }
    void loadPreferences();
    return () => { canceled = true; };
  }, []);

  const selected = columnDraft ?? preferences ?? DEFAULT_PREFERENCES;
  const orderedColumns = selected.columnOrder.flatMap(field => COLUMNS_BY_FIELD.get(field) ?? []);
  const visibleColumns = orderedColumns.filter(column => selected.visibleColumns.includes(column.field));
  const showAmount = selected.visibleColumns.includes('amount');

  async function finishCustomization() {
    if (!columnDraft) return;
    setColumnDraft(null);
    setPreferences(columnDraft);
    if (columnDraft === savedPreferences.current) return;

    setSavingColumns(true);
    try {
      const result = await saveColumnPreferencesAction({
        resource: COLUMNS_RESOURCE,
        ...columnDraft,
        columnWidths: {},
      });
      if (!result.ok) throw new Error(result.error);
      savedPreferences.current = columnDraft;
    } catch {
      showMessage('Não foi possível salvar as preferências de colunas.', 'error');
    } finally {
      setSavingColumns(false);
    }
  }

  async function generate() {
    setBusy(true);
    try {
      const result = await getOverdueLeaseReportAction({ asOf, companyIds });
      if (!result.ok) throw new Error(result.error);
      setGenerated({ key, data: result.data });
    } catch (error) {
      showMessage(error instanceof Error ? error.message : 'Erro ao gerar relatório.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function exportReport(kind: typeof EXPORT_FORMATS[number][0]) {
    if (!tableRef.current) return;
    const table = tableRef.current.cloneNode(true) as HTMLTableElement;
    const filename = `locacoes-atrasadas-${asOf}`;
    const context = {
      auditResource: 'lease-reports' as const,
      reportTitle: 'Relatório de Locações Atrasadas',
      periodLabel: `Pendências anteriores a ${formatDate(asOf)}`,
      dateRange: { from: asOf, to: asOf },
      userName: user?.name ?? '—',
      filterLabels: companyIds.length
        ? [`Empresas: ${companies.filter(company => companyIds.includes(company.id)).map(company => company.name).join(', ')}`]
        : [],
    };
    try {
      if (kind === 'excel') await exportTableToExcel(table, filename, 'lease-reports');
      else if (kind === 'pdf') await exportTableToPDF(table, filename, context);
      else await printReportElement(table, context);
    } catch (error) {
      showMessage(error instanceof Error ? error.message : 'Erro ao exportar.', 'error');
    }
  }

  return (
    <Section title="Relatório de Locações Atrasadas" action={<ReportingCompanyFilter />}>
      <LeaseReportsShell>
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm text-content">
              Data limite
              <input
                type="date"
                aria-label="Data limite dos atrasos"
                value={asOf}
                onChange={event => setAsOf(event.target.value)}
                className="mt-1 block rounded-lg border border-ui-border bg-surface p-2"
              />
            </label>
            <button type="button" onClick={() => void generate()} disabled={busy || !asOf} className="rounded-lg bg-brand px-4 py-2 text-sm text-white disabled:opacity-50">
              {busy ? 'Gerando…' : 'Gerar relatório'}
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                aria-label="Personalizar colunas"
                title="Personalizar colunas"
                disabled={!preferences || savingColumns}
                onClick={() => setColumnDraft(preferences)}
                className="rounded-lg border border-ui-border p-2 text-content-muted disabled:opacity-50"
              >
                <Settings2 size={20} />
              </button>
              {can('lease-reports', 'export') && EXPORT_FORMATS.map(([kind, Icon, label]) => (
                <button
                  key={kind}
                  type="button"
                  aria-label={label}
                  title={label}
                  disabled={!report || !preferences || busy || visibleColumns.length === 0}
                  onClick={() => void exportReport(kind)}
                  className="rounded-lg border border-ui-border p-2 text-content-muted disabled:opacity-50"
                >
                  <Icon size={20} />
                </button>
              ))}
            </div>
          </div>
          <p className="text-sm text-content-muted">Repasses de aluguel pendentes e vencidos, incluindo contratos encerrados que ainda têm valores a receber.</p>
          {report && (
            <>
              <p className="font-semibold text-content">
                {report.rows.length} repasse(s){showAmount && ` — Total: ${formatCurrency(report.total)}`}
              </p>
              {report.unmatched.length > 0 && (
                <p role="alert" className="text-sm text-orange-600">
                  {report.unmatched.length} lançamento(s) de aluguel sem contrato identificado. Confira o vínculo no financeiro.
                </p>
              )}
              {visibleColumns.length > 0 ? (
                <div className="overflow-auto">
                  <table ref={tableRef} className="w-full text-left text-sm text-content">
                    <thead>
                      <tr>
                        {visibleColumns.map(column => (
                          <th key={column.field} scope="col" className="border-b border-ui-border p-2">{column.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {report.rows.map(row => (
                        <tr key={row.id}>
                          {visibleColumns.map(column => (
                            <td key={column.field} className="border-b border-ui-border p-2">
                              {column.format ? column.format(row) : row[column.field]}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {report.rows.length === 0 && (
                        <tr><td colSpan={visibleColumns.length} className="p-6 text-center">Nenhum repasse vencido e pendente até a data selecionada.</td></tr>
                      )}
                    </tbody>
                    {showAmount && (
                      <tfoot>
                        <tr>
                          {visibleColumns.map((column, index) => (
                            <td key={column.field} className="p-2 font-semibold">
                              {index === 0 && (column.field === 'amount' ? 'Total: ' : 'Total')}
                              {column.field === 'amount' && formatCurrency(report.total)}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              ) : (
                <p className="text-sm text-content-muted">Selecione ao menos uma coluna em Personalizar colunas para visualizar ou exportar o relatório.</p>
              )}
            </>
          )}
          <ColumnCustomizer
            isOpen={columnDraft !== null}
            onClose={() => void finishCustomization()}
            columns={orderedColumns}
            onReorder={columns => setColumnDraft(current => current && { ...current, columnOrder: columns.map(column => column.field) })}
            onReset={() => setColumnDraft(DEFAULT_PREFERENCES)}
            visibleColumns={selected.visibleColumns}
            onVisibilityChange={fields => setColumnDraft(current => current && { ...current, visibleColumns: fields })}
          />
        </div>
      </LeaseReportsShell>
    </Section>
  );
}
