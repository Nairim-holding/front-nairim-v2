'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { canReconcile, currentMonthPeriod, guessInstitution, type StatementRow } from '@/core/entities/open-finance-reconciliation';
import { OPEN_FINANCE_REFRESH_INTERVAL_MS } from '@/core/entities/open-finance';
import MovementReview from '@/components/domain/financial/OpenFinance/MovementReview';
import { usePermissions } from '@/contexts/PermissionsContext';
import {
  getOpenFinanceRefreshAction, getOpenFinanceStatementAction, ignoreOpenFinanceMovementAction, refreshOpenFinanceStatementAction,
} from '@/server/actions/open-finance';
import { describeActionError } from '@/shared/actions/action-result';
import OpenFinanceDialog, { openFinanceButtonClass, openFinanceInputClass } from '@/components/domain/financial/OpenFinance/OpenFinanceDialog';

const settingsPath = '/dashboard/instituicoes-financeiras?openFinance=1';

const REFRESH_POLL_MS = 3000;
const REFRESH_MAX_POLLS = 40;
const STALE_AFTER_MS = { bank: 24 * 60 * 60_000, 'meu-pluggy': 48 * 60 * 60_000 };

function displayDate(date: string) {
  return date.split('-').reverse().join('/');
}

const smallButtonClass = 'mt-1 inline-flex items-center justify-center rounded-md border border-ui-border bg-surface px-2 py-1 text-xs font-medium text-content hover:bg-surface-subtle disabled:opacity-50';
const rememberKey = (bankName: string) => 'nairim:open-finance-institution:' + bankName;

function remembered(bankName: string) {
  try { return localStorage.getItem(rememberKey(bankName)); } catch { return null; }
}

function remember(bankName: string, id: string) {
  try {
    if (id) localStorage.setItem(rememberKey(bankName), id);
    else localStorage.removeItem(rememberKey(bankName));
  } catch { /* navegação privada: só não lembra a escolha */ }
}

type StatementResult = Awaited<ReturnType<typeof getOpenFinanceStatementAction>>;
type StatementView = Extract<StatementResult, { ok: true }>['data'];

export default function OpenFinanceStatementDialog({ onClose, canViewSettings, onCompleted }: {
  onClose: () => void; canViewSettings: boolean; onCompleted: () => void;
}) {
  const [period, setPeriod] = useState(() => currentMonthPeriod());
  const [appliedPeriod, setAppliedPeriod] = useState(period);
  const [view, setView] = useState<StatementView>();
  const [rows, setRows] = useState<StatementRow[]>([]);
  const [institutionId, setInstitutionId] = useState('');
  const [reviewing, setReviewing] = useState<StatementRow>();
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ignoring, setIgnoring] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const open = useRef(true);
  const { can } = usePermissions();
  const canEdit = can('financial-transactions', 'edit');

  async function setIgnored(movement: StatementRow, ignored: boolean) {
    setIgnoring(movement.id);
    setError('');
    setMessage('');
    try {
      const result = await ignoreOpenFinanceMovementAction({
        period: movement.period, movementId: movement.id, amount: movement.amount, date: movement.date, ignored,
      });
      if (!result.ok) { setError(describeActionError(result)); return; }
      setRows(current => current.map(row => row.id === movement.id ? { ...row, ignored } : row));
      setMessage(ignored ? 'Movimento ignorado. Ele não entra mais como "sem lançamento".' : 'O movimento voltou para a conciliação.');
    } catch {
      setError('Não foi possível atualizar o movimento. Tente novamente.');
    } finally {
      setIgnoring('');
    }
  }

  const load = useCallback(async (requestedPeriod: typeof period, cursor?: string) => {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const result = await getOpenFinanceStatementAction({ ...requestedPeriod, cursor });
      if (!result.ok) { setError(describeActionError(result)); return false; }
      const data = result.data;
      setView(data);
      setStale(data.status === 'ready' && Boolean(data.lastUpdatedAt) && Date.now() - Date.parse(data.lastUpdatedAt!) > STALE_AFTER_MS[data.source]);
      setAppliedPeriod(requestedPeriod);
      if (data.status === 'ready') {
        setInstitutionId(current => data.institutions.some(i => i.id === current) ? current
          : guessInstitution(data.bankName, data.institutions, data.movements, remembered(data.bankName)));
        setRows((current) => cursor
          ? [...new Map([...current, ...data.movements].map((movement) => [movement.id, movement])).values()]
          : data.movements);
      } else {
        setInstitutionId('');
        setRows([]);
      }
      return true;
    } catch {
      setError('Não foi possível consultar o extrato. Tente novamente.');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => { void load(currentMonthPeriod()); });
    return () => cancelAnimationFrame(frame);
  }, [load]);

  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  async function refresh() {
    setRefreshing(true);
    setError('');
    setMessage('');
    try {
      let result = await refreshOpenFinanceStatementAction();
      for (let poll = 0; open.current && result.ok && result.data.status === 'updating' && poll < REFRESH_MAX_POLLS; poll++) {
        await new Promise(resolve => setTimeout(resolve, REFRESH_POLL_MS));
        if (open.current) result = await getOpenFinanceRefreshAction();
      }
      if (!open.current) return;
      if (!result.ok) { setError(describeActionError(result)); return; }
      const { status, lastUpdatedAt } = result.data;
      if (status === 'updating') setMessage('O banco ainda está respondendo. Aguarde alguns minutos e clique em Consultar.');
      else if (status === 'failed') setError('O banco não concluiu a atualização. Tente novamente mais tarde.');
      else if (await load(appliedPeriod) && status !== 'reauthorize') {
        const nextAt = lastUpdatedAt && new Date(Date.parse(lastUpdatedAt) + OPEN_FINANCE_REFRESH_INTERVAL_MS)
          .toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        setMessage(status === 'automatic' ? 'O Meu Pluggy atualiza o extrato sozinho uma vez por dia.' : status === 'recent'
          ? `O extrato já foi atualizado na última hora. A próxima atualização fica liberada às ${nextAt}.`
          : 'Extrato atualizado com o banco.');
      }
    } catch {
      if (open.current) setError('Não foi possível atualizar o extrato. Tente novamente.');
    } finally {
      if (open.current) setRefreshing(false);
    }
  }

  const accountMissing = view?.status === 'not-connected' || view?.status === 'reauthorize';
  const institution = view?.status === 'ready' && view.institutions.find(i => i.id === institutionId);
  const own = (movement: StatementRow) => movement.matches.filter(m => m.institutionId === institutionId);
  const ownLeases = (movement: StatementRow) => movement.leases.filter(l => l.institutionId === institutionId);
  const summary = institution ? rows.reduce((acc, row) => {
    if (row.linked) acc.linked++;
    else if (row.ignored) acc.ignored++;
    else if (!canReconcile(row)) acc.other++;
    else if (own(row).length || ownLeases(row).length) acc.found++;
    else acc.missing++;
    return acc;
  }, { linked: 0, ignored: 0, found: 0, missing: 0, other: 0 }) : null;
  const busy = loading || refreshing || Boolean(ignoring);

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
            <button type="submit" className={openFinanceButtonClass} disabled={loading || refreshing}>Consultar</button>
          </form>
        )}
        {view?.status === 'ready' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{view.bankName}</p>
              <div className="flex flex-wrap items-center gap-3">
                {view.lastUpdatedAt && <p className="text-content-muted">Atualização do banco em {new Date(view.lastUpdatedAt).toLocaleString('pt-BR')}</p>}
                {view.source === 'meu-pluggy' ? <p className="text-content-muted">Atualiza sozinho uma vez por dia</p> : (
                  <button type="button" className={openFinanceButtonClass} disabled={busy} onClick={() => void refresh()}>
                    {refreshing ? 'Atualizando…' : 'Atualizar agora'}
                  </button>
                )}
              </div>
            </div>
            {refreshing && <p role="status" className="text-content-muted">Buscando os movimentos novos no banco. Pode levar até dois minutos.</p>}
            {stale && !refreshing && <p className="text-state-warning">{view.source === 'meu-pluggy'
              ? 'Este extrato está desatualizado há mais de dois dias. Confira a conexão do banco em meu.pluggy.ai.'
              : 'Este extrato está desatualizado há mais de um dia. Clique em Atualizar agora para buscar os movimentos novos.'}</p>}
            {canViewSettings && (
              <label className="grid gap-1">
                Instituição no sistema para conciliar este extrato
                <select className={openFinanceInputClass} value={institutionId} disabled={loading}
                  onChange={event => { setInstitutionId(event.target.value); remember(view.bankName, event.target.value); }}>
                  <option value="">{view.institutions.length ? 'Selecione a conta correspondente' : 'Nenhuma instituição ativa'}</option>
                  {view.institutions.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </label>
            )}
            {summary && rows.length > 0 && (
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-content-muted" role="status">
                <span><strong className="text-state-success">{summary.found}</strong> já lançados, aguardando vínculo</span>
                <span><strong className="text-state-warning">{summary.missing}</strong> sem lançamento</span>
                <span><strong className="text-content">{summary.linked}</strong> vinculados</span>
                {summary.ignored > 0 && <span><strong className="text-content">{summary.ignored}</strong> ignorados</span>}
              </p>
            )}
            {!institution && view.institutions.length > 0 && canViewSettings && (
              <p className="text-state-warning">Selecione a instituição para identificar os lançamentos de cada movimento.</p>
            )}
            {message && <p role="status" className="text-state-success">{message}</p>}
            <div className="overflow-x-auto rounded-lg border border-ui-border">
              <table className="w-full text-left">
                <thead className="bg-surface-subtle text-content-muted">
                  <tr><th className="px-3 py-2">Data</th><th className="px-3 py-2">Descrição</th><th className="px-3 py-2 text-right">Valor</th><th className="px-3 py-2">Conciliação</th></tr>
                </thead>
                <tbody className="divide-y divide-ui-border">
                  {rows.map((movement) => {
                    const found = own(movement);
                    const leases = ownLeases(movement);
                    return (
                    <tr key={movement.id}>
                      <td className="whitespace-nowrap px-3 py-2">{displayDate(movement.date)}</td>
                      <td className="min-w-40 px-3 py-2">{movement.description}</td>
                      <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${movement.amount < 0 ? 'text-state-error' : 'text-state-success'}`}>
                        {movement.amount.toLocaleString('pt-BR', { style: 'currency', currency: movement.currency })}
                      </td>
                      <td className="min-w-44 max-w-60 px-3 py-2 align-top">
                        {movement.linked ? (
                          <><strong className="text-state-success">Vinculado</strong><p className="break-words text-xs">{movement.linked}</p></>
                        ) : movement.ignored ? (
                          <>
                            <strong className="text-content-muted">Ignorado</strong>
                            <p className="text-xs text-content-muted">Não terá lançamento próprio.</p>
                            {canEdit && (
                              <button type="button" className={smallButtonClass} disabled={busy}
                                onClick={() => void setIgnored(movement, false)}>
                                {ignoring === movement.id ? 'Desfazendo…' : 'Desfazer'}
                              </button>
                            )}
                          </>
                        ) : !canReconcile(movement) ? <span className="text-content-muted">Valor não suportado</span>
                          : !institution ? <span className="text-content-muted">Selecione a instituição</span>
                          : found.length === 1 ? (
                            <>
                              <strong className="text-state-success">Já lançado</strong>
                              <p className="break-words text-xs text-content-muted">
                                {found[0].description || 'Sem descrição'} · {displayDate(found[0].date)}{found[0].status === 'PENDING' && ' · pendente'}
                              </p>
                              <button type="button" className={smallButtonClass} disabled={loading} onClick={() => setReviewing(movement)}>Conferir e vincular</button>
                            </>
                          ) : found.length === 0 && leases.length > 0 ? (
                            <>
                              <strong className="text-state-success">
                                {leases.length === 1 ? 'Repasse de locação' : leases.length + ' repasses possíveis'}
                              </strong>
                              {leases.length === 1 && (
                                <p className="break-words text-xs text-content-muted">
                                  {leases[0].property} · aluguel de {leases[0].gross.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                </p>
                              )}
                              <button type="button" className={smallButtonClass} disabled={loading} onClick={() => setReviewing(movement)}>Conferir e vincular</button>
                            </>
                          ) : found.length > 1 ? (
                            <>
                              <strong className="text-state-success">{found.length} lançamentos possíveis</strong>
                              <button type="button" className={smallButtonClass} disabled={loading} onClick={() => setReviewing(movement)}>Escolher</button>
                            </>
                          ) : (
                            <>
                              <strong className="text-state-warning">Não lançado</strong>
                              <span className="flex flex-wrap gap-1">
                                <button type="button" className={smallButtonClass} disabled={busy} onClick={() => setReviewing(movement)}>Lançar</button>
                                {canEdit && (
                                  <button type="button" className={smallButtonClass} disabled={busy}
                                    title="Para movimento que não terá lançamento próprio, como uma guia que paga vários lançamentos"
                                    onClick={() => void setIgnored(movement, true)}>
                                    {ignoring === movement.id ? 'Ignorando…' : 'Ignorar'}
                                  </button>
                                )}
                              </span>
                            </>
                          )}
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
