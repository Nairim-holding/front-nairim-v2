'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { canReconcile, type StatementRow } from '@/core/entities/open-finance-reconciliation';
import MovementReview from '@/components/domain/financial/OpenFinance/MovementReview';
import { getOpenFinanceStatementAction } from '@/server/actions/open-finance';
import { describeActionError } from '@/shared/actions/action-result';
import OpenFinanceDialog, { openFinanceButtonClass, openFinanceInputClass } from '@/components/domain/financial/OpenFinance/OpenFinanceDialog';

const settingsPath = '/dashboard/instituicoes-financeiras?openFinance=1';

function recentPeriod() {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29);
  const isoDate = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  return { start: isoDate(start), end: isoDate(today) };
}

function displayDate(date: string) {
  return date.split('-').reverse().join('/');
}

type StatementResult = Awaited<ReturnType<typeof getOpenFinanceStatementAction>>;
type StatementView = Extract<StatementResult, { ok: true }>['data'];

export default function OpenFinanceStatementDialog({ onClose, canViewSettings, onCompleted }: {
  onClose: () => void; canViewSettings: boolean; onCompleted: () => void;
}) {
  const [period, setPeriod] = useState(recentPeriod);
  const [appliedPeriod, setAppliedPeriod] = useState(period);
  const [view, setView] = useState<StatementView>();
  const [rows, setRows] = useState<StatementRow[]>([]);
  const [institutionId, setInstitutionId] = useState('');
  const [reviewing, setReviewing] = useState<StatementRow>();
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (requestedPeriod: typeof period, cursor?: string) => {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const result = await getOpenFinanceStatementAction({ ...requestedPeriod, cursor });
      if (!result.ok) { setError(describeActionError(result)); return; }
      const data = result.data;
      setView(data);
      setAppliedPeriod(requestedPeriod);
      if (data.status === 'ready') {
        const sameName = data.institutions.filter(i => i.name.localeCompare(data.bankName, 'pt-BR', { sensitivity: 'base' }) === 0);
        setInstitutionId(current => data.institutions.some(i => i.id === current) ? current
          : sameName.length === 1 ? sameName[0].id : '');
        setRows((current) => cursor
          ? [...new Map([...current, ...data.movements].map((movement) => [movement.id, movement])).values()]
          : data.movements);
      } else {
        setInstitutionId('');
        setRows([]);
      }
    } catch {
      setError('Não foi possível consultar o extrato. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => { void load(recentPeriod()); });
    return () => cancelAnimationFrame(frame);
  }, [load]);

  const accountMissing = view?.status === 'not-connected' || view?.status === 'reauthorize';
  const institution = view?.status === 'ready' && view.institutions.find(i => i.id === institutionId);

  return (
    <OpenFinanceDialog title="Extrato bancário" onClose={onClose}>
      <div className="space-y-4 text-sm" aria-busy={loading}>
        {error && <p role="alert" className="text-state-error">{error}</p>}
        {loading && <p role="status" className="text-content-muted">Consultando extrato…</p>}
        {view?.status === 'disabled' && <p className="text-content-muted">Open Finance ainda não foi configurado neste ambiente.</p>}
        {view?.status === 'pending' && <p className="text-content-muted">O banco ainda está disponibilizando o extrato.</p>}
        {accountMissing && (
          <div className="space-y-3">
            <p>{view.status === 'reauthorize' ? 'A conta precisa ser autorizada novamente.' : 'Nenhuma conta bancária vinculada por Open Finance.'}</p>
            {canViewSettings && <Link href={settingsPath} className={openFinanceButtonClass}>Abrir Instituições Financeiras</Link>}
          </div>
        )}
        {!accountMissing && view?.status !== 'disabled' && (
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void load(period); }}>
            <label className="grid gap-1">
              Data inicial
              <input required type="date" max={period.end || undefined} value={period.start} disabled={loading}
                onChange={(event) => setPeriod({ ...period, start: event.target.value })} className={openFinanceInputClass} />
            </label>
            <label className="grid gap-1">
              Data final
              <input required type="date" min={period.start || undefined} value={period.end} disabled={loading}
                onChange={(event) => setPeriod({ ...period, end: event.target.value })} className={openFinanceInputClass} />
            </label>
            <button type="submit" className={openFinanceButtonClass} disabled={loading}>Consultar</button>
          </form>
        )}
        {view?.status === 'ready' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{view.bankName}</p>
              {view.lastUpdatedAt && <p className="text-content-muted">Atualização do banco em {new Date(view.lastUpdatedAt).toLocaleString('pt-BR')}</p>}
            </div>
            {canViewSettings && (
              <label className="grid gap-1">
                Instituição no Nairim para conciliar este extrato
                <select className={openFinanceInputClass} value={institutionId} disabled={loading}
                  onChange={event => setInstitutionId(event.target.value)}>
                  <option value="">{view.institutions.length ? 'Selecione a conta correspondente' : 'Nenhuma instituição ativa'}</option>
                  {view.institutions.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </label>
            )}
            {message && <p role="status" className="text-state-success">{message}</p>}
            <div className="overflow-x-auto rounded-lg border border-ui-border">
              <table className="w-full text-left">
                <thead className="bg-surface-subtle text-content-muted">
                  <tr><th className="px-3 py-2">Data</th><th className="px-3 py-2">Descrição</th><th className="px-3 py-2 text-right">Valor</th><th className="px-3 py-2">Conciliação</th></tr>
                </thead>
                <tbody className="divide-y divide-ui-border">
                  {rows.map((movement) => {
                    const count = movement.matches.filter(m => m.institutionId === institutionId).length;
                    return (
                    <tr key={movement.id}>
                      <td className="whitespace-nowrap px-3 py-2">{displayDate(movement.date)}</td>
                      <td className="min-w-40 px-3 py-2">{movement.description}</td>
                      <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${movement.amount < 0 ? 'text-state-error' : 'text-state-success'}`}>
                        {movement.amount.toLocaleString('pt-BR', { style: 'currency', currency: movement.currency })}
                      </td>
                      <td className="px-3 py-2">
                        {movement.linked ? (
                          <><strong className="text-state-success">Vinculado</strong><p className="text-xs">{movement.linked}</p></>
                        ) : !canReconcile(movement) ? 'Valor não suportado' : institution ? (
                          <button type="button" className={openFinanceButtonClass} disabled={loading} onClick={() => setReviewing(movement)}>
                            {count ? (count === 1 ? '1 possível vínculo' : count + ' possíveis vínculos') : 'Analisar'}
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                    );
                  })}
                  {rows.length === 0 && <tr><td colSpan={4} className="px-3 py-4 text-center text-content-muted">{view.nextCursor ? 'Nenhuma movimentação efetivada nesta página.' : 'Nenhuma movimentação efetivada neste período.'}</td></tr>}
                </tbody>
              </table>
            </div>
            {view.nextCursor && (
              <button type="button" className={openFinanceButtonClass} disabled={loading} onClick={() => void load(appliedPeriod, view.nextCursor ?? undefined)}>
                Carregar mais
              </button>
            )}
            {reviewing && institution && (
              <MovementReview movement={reviewing} institution={institution} onClose={() => setReviewing(undefined)}
                onSaved={({ id, description }) => {
                  setRows(current => current.map(row => row.id === reviewing.id
                    ? { ...row, linked: description || 'Lançamento sem descrição' }
                    : { ...row, matches: row.matches.filter(m => m.id !== id) }));
                  setMessage('Movimento vinculado com sucesso.');
                  setReviewing(undefined);
                  onCompleted();
                }} />
            )}
          </>
        )}
      </div>
    </OpenFinanceDialog>
  );
}
