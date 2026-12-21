'use client';

/**
 * Dados exibidos junto da resposta: tabela ou indicadores com os valores que
 * vieram do banco (não passam pelo modelo) e a fonte logo abaixo.
 */
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { formatBRL, formatDateBR, formatPercentBR } from '@/core/ai/format';
import type { ColumnFormat, DataBlock, SourceRef } from '@/core/ai/types';
import { FOCUS_RING } from './styles';

// ECharts só é baixado quando alguma resposta traz gráfico.
const ChartBlockView = dynamic(() => import('./ChartBlockView'), {
  ssr: false,
  loading: () => <div className="h-40 animate-pulse rounded-xl border border-ui-border-soft bg-surface" aria-hidden="true" />,
});

/** Endereço externo (resultado de busca), montado no servidor: só http(s) vira link. */
function linkHost(value: string): string | null {
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    return new URL(value).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function formatCell(value: string | number | null, format: ColumnFormat): string {
  if (value === null || value === '') return '—';
  if (format === 'currency') return formatBRL(Number(value));
  if (format === 'date') return formatDateBR(String(value));
  if (format === 'percent') return formatPercentBR(Number(value));
  if (format === 'number') return Number(value).toLocaleString('pt-BR');
  if (format === 'link') return linkHost(String(value)) ?? '—';
  return String(value);
}

const isNumeric = (format: ColumnFormat) => format === 'currency' || format === 'number' || format === 'percent';

export function SourceNote({ source, onNavigate }: { source: SourceRef; onNavigate?: () => void }) {
  return (
    <p className="mt-1.5 text-xs text-content-muted">
      Fonte: {source.module} · {source.label}
      {source.href && (
        <>
          {' · '}
          <Link href={source.href} onClick={onNavigate} className={`rounded text-content-secondary underline decoration-brand underline-offset-2 ${FOCUS_RING}`}>
            Abrir no sistema
          </Link>
        </>
      )}
    </p>
  );
}

export default function DataBlockView({ block, onNavigate }: { block: DataBlock; onNavigate?: () => void }) {
  return (
    <figure className="min-w-0" aria-label={block.kind === 'chart' ? `Gráfico: ${block.title}` : undefined}>
      {block.kind === 'chart' ? (
        <ChartBlockView block={block} />
      ) : block.kind === 'metrics' ? (
        <dl aria-label={block.title} className="grid grid-cols-2 gap-2">
          {block.metrics.map((metric) => (
            <div key={metric.label} className="rounded-xl border border-ui-border-soft bg-surface p-3">
              <dt className="text-xs text-content-muted">{metric.label}</dt>
              <dd className="mt-0.5 text-base font-semibold text-content">{formatCell(metric.value, metric.format)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <>
          <div
            role="region"
            tabIndex={0}
            aria-label={`Tabela: ${block.title}`}
            className={`max-h-72 overflow-auto rounded-xl border border-ui-border-soft bg-surface ${FOCUS_RING}`}
          >
            <table className="w-full border-collapse text-xs">
              <caption className="sr-only">{block.source.label}</caption>
              <thead className="sticky top-0 bg-surface-subtle">
                <tr>
                  {block.columns.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      className={`whitespace-nowrap px-3 py-2 font-semibold text-content-secondary ${isNumeric(column.format) ? 'text-right' : 'text-left'}`}
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row) => (
                  <tr key={row.id} className="border-t border-ui-border-soft">
                    {block.columns.map((column, index) => {
                      const value = formatCell(row.cells[column.key] ?? null, column.format);
                      return (
                        <td
                          key={column.key}
                          className={`px-3 py-2 align-top text-content ${isNumeric(column.format) ? 'whitespace-nowrap text-right tabular-nums' : 'text-left'} ${column.format === 'date' ? 'whitespace-nowrap' : ''}`}
                        >
                          {column.format === 'link' && linkHost(String(row.cells[column.key] ?? '')) ? (
                            <a href={String(row.cells[column.key])} target="_blank" rel="noopener noreferrer nofollow" className={`whitespace-nowrap rounded underline decoration-brand underline-offset-2 ${FOCUS_RING}`}>
                              {value}
                            </a>
                          ) : index === 0 && row.href ? (
                            <Link href={row.href} onClick={onNavigate} className={`rounded underline decoration-brand underline-offset-2 ${FOCUS_RING}`}>
                              {value}
                            </Link>
                          ) : value}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {block.truncated && (
            <p className="mt-1 text-xs text-content-muted">
              A tabela mostra só parte dos {block.total.toLocaleString('pt-BR')} registros. Os totais consideram todos.
            </p>
          )}
        </>
      )}
      <figcaption>
        <SourceNote source={block.source} onNavigate={onNavigate} />
      </figcaption>
    </figure>
  );
}
