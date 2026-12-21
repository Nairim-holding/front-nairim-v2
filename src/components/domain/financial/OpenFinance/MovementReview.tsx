'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { usePermissions } from '@/contexts/PermissionsContext';
import QuickCreateAutocomplete from '@/components/ui/QuickCreateAutocomplete';
import {
  MATCH_DAYS, type Candidate, type Classification, type Decision, type Option, type StatementRow,
} from '@/core/entities/open-finance-reconciliation';
import { confirmOpenFinanceMovementAction, reviewOpenFinanceMovementAction } from '@/server/actions/open-finance';
import { describeActionError } from '@/shared/actions/action-result';
import { displayDate } from '@/shared/utils/date-utils';
import OpenFinanceDialog, { openFinanceButtonClass, openFinanceInputClass } from '@/components/domain/financial/OpenFinance/OpenFinanceDialog';

// Sem largura fixa, o select cresce até o nome mais longo da lista e o modal ganha rolagem lateral.
const fieldClass = openFinanceInputClass + ' w-full min-w-0 max-w-full';
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

type Review = Extract<Awaited<ReturnType<typeof reviewOpenFinanceMovementAction>>, { ok: true }>['data'];
interface Props {
  movement: StatementRow;
  institution: Option;
  onClose: () => void;
  onSaved: (transaction: { id: string; description: string }) => void;
}

/** Mesmo campo da grade de Lançamentos: digitar filtra a lista, sem rolar até o item. */
function Field({ label, options, value, onChange, required }: {
  label: string; options: Option[]; value: string | null; onChange: (value: string) => void; required?: boolean;
}) {
  const items = useMemo(() => options.map(option => ({ value: option.id, label: option.name })), [options]);
  return (
    <div className="grid min-w-0 gap-1">
      <span aria-hidden="true">{label}{required && <span className="text-state-error"> *</span>}</span>
      <QuickCreateAutocomplete size="md" allowCreate={false} ariaLabel={label} options={items} value={value ?? ''}
        placeholder={required ? 'Digite para buscar' : 'Nenhum · digite para buscar'} onChange={onChange} />
    </div>
  );
}

/** Classificação do lançamento já existente, para conferir antes de vincular. */
function Classified({ candidate }: { candidate: Candidate }) {
  const parts = [
    ['Categoria', candidate.category], ['Subcategoria', candidate.subcategory],
    ['Centro', candidate.center], ['Contato', candidate.supplier],
  ] as const;
  return (
    <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs">
      {parts.map(([label, value]) => (
        <Fragment key={label}>
          <dt className="text-content-muted">{label}</dt>
          <dd className="min-w-0 break-words">{value || '—'}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

export default function MovementReview({ movement, institution, onClose, onSaved }: Props) {
  const { can } = usePermissions();
  const canEdit = can('financial-transactions', 'edit');
  const canCreate = can('financial-transactions', 'create');
  const [reference] = useState(() => ({
    period: movement.period, movementId: movement.id, amount: movement.amount, date: movement.date, institutionId: institution.id,
  }));
  const [review, setReview] = useState<Review>();
  const [classification, setClassification] = useState<Classification>();
  const [description, setDescription] = useState(movement.description);
  const [eventDate, setEventDate] = useState(movement.date);
  const [choice, setChoice] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const frame = requestAnimationFrame(async () => {
      try {
        const result = await reviewOpenFinanceMovementAction(reference);
        if (cancelled) return;
        if (!result.ok) { setError(describeActionError(result)); return; }
        setReview(result.data);
        setClassification(result.data.classification);
        const { candidates, suggestedId } = result.data;
        const linkable = candidates.filter(c => !(c.transfer && c.status === 'PENDING'));
        const preferred = linkable.find(c => c.id === suggestedId) ?? (linkable.length === 1 ? linkable[0] : undefined);
        const { leases } = result.data;
        if (preferred && canEdit) setChoice(preferred.id);
        else if (!candidates.length && leases.length === 1 && canEdit) setChoice('lease:' + leases[0].leaseId);
        else if (!candidates.length && !leases.length && canCreate) setChoice('new');
      } catch {
        if (!cancelled) setError('Não foi possível analisar o movimento. Abra a revisão novamente.');
      }
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [reference, canCreate, canEdit]);

  async function save(decision: Decision) {
    setSaving(true);
    setError('');
    try {
      const result = await confirmOpenFinanceMovementAction(reference, decision);
      if (!result.ok) setError(describeActionError(result));
      else onSaved(result.data);
    } catch {
      setError('Não foi possível confirmar a operação. Consulte o extrato antes de tentar novamente.');
    } finally {
      setSaving(false);
    }
  }

  const selected = review?.candidates.find(c => c.id === choice);
  const pending = selected?.status === 'PENDING';
  const lease = review?.leases.find(l => 'lease:' + l.leaseId === choice);
  const found = (review?.candidates.length ?? 0) + (review?.leases.length ?? 0);
  return (
    <OpenFinanceDialog title="Revisar movimento" onClose={() => { if (!saving) onClose(); }}>
      <div className="space-y-4 text-sm" aria-busy={saving || (!error && !review)}>
        <div className="rounded-lg bg-surface-subtle p-3">
          <div className="flex flex-wrap justify-between gap-2 font-semibold">
            <span>{institution.name} · {displayDate(movement.date)}</span>
            <span className={movement.amount < 0 ? 'text-state-error' : 'text-state-success'}>
              {movement.amount < 0 ? 'Despesa' : 'Receita'} · {movement.amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
            </span>
          </div>
          <p className="mt-1 break-words">{movement.description}</p>
        </div>
        {!review && !error && <p role="status">Buscando lançamentos e preparando sugestões…</p>}
        {review && classification && (
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            if (saving) return;
            if (selected && canEdit) void save({ kind: 'link', transactionId: selected.id, version: selected.version });
            if (lease && canEdit) void save({ kind: 'lease', leaseId: lease.leaseId });
            if (choice === 'new' && canCreate && !classification.category_id) { setError('Selecione a categoria.'); return; }
            if (choice === 'new' && canCreate) void save({
              kind: 'create', eventDate, description, classification, reviewedIds: review.candidates.map(c => c.id),
            });
          }}>
            <p className="text-content-muted">
              {review.ai ? 'Análise com IA.' : 'Análise local, sem IA.'} Confira as sugestões antes de confirmar.
            </p>
            <fieldset disabled={saving} className="min-w-0 space-y-2">
              <legend className="mb-1 font-semibold">{found ? 'Possíveis vínculos' : 'Nenhum lançamento compatível'}</legend>
              <p className="text-content-muted">Mesma instituição, valor e tipo, com data de efetivação até {MATCH_DAYS} dias antes ou depois.</p>
              {review.candidates.map(c => {
                const blocked = c.transfer && c.status === 'PENDING';
                return (
                  <label key={c.id} className="flex items-start gap-3 rounded-lg border border-ui-border p-3">
                    <input type="radio" name="choice" className="mt-1" checked={choice === c.id}
                      disabled={!canEdit || blocked} onChange={() => setChoice(c.id)} />
                    <span className="min-w-0 break-words">
                      <strong>{c.description || 'Sem descrição'}</strong>
                      {review.suggestedId === c.id && <span className="ml-2 text-brand">Sugestão da IA</span>}
                      <span className="block text-content-muted">
                        {displayDate(c.date)} · {c.status === 'PENDING' ? 'Pendente' : 'Concluído'}{c.transfer && ' · Transferência'}
                      </span>
                      <Classified candidate={c} />
                      {blocked && 'Conclua a transferência em Lançamentos antes de vincular.'}
                    </span>
                  </label>
                );
              })}
              {review.leases.map(l => (
                <label key={l.leaseId} className="flex items-start gap-3 rounded-lg border border-ui-border p-3">
                  <input type="radio" name="choice" className="mt-1" checked={choice === 'lease:' + l.leaseId}
                    disabled={!canEdit} onChange={() => setChoice('lease:' + l.leaseId)} />
                  <span className="min-w-0 flex-1 break-words">
                    <strong>Repasse de locação · {l.property}</strong>
                    <span className="block text-content-muted">
                      {l.tenant} · vencimento {displayDate(l.dueDate)}{l.pending > 0 && ` · ${l.pending} pendente${l.pending > 1 ? 's' : ''}`}
                    </span>
                    <span className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 tabular-nums">
                      <span>Crédito locação</span><span className="text-right">{brl(l.gross)}</span>
                      {l.iptu > 0 && <><span>Restituição IPTU</span><span className="text-right">{brl(l.iptu)}</span></>}
                      {l.condominium > 0 && <><span>Condomínio</span><span className="text-right">{brl(l.condominium)}</span></>}
                      {l.commission > 0 && <><span>Comissão imobiliária</span><span className="text-right text-state-error">−{brl(l.commission)}</span></>}
                      {l.withholding > 0 && <><span>IRRF</span><span className="text-right text-state-error">−{brl(l.withholding)}</span></>}
                      <strong className="border-t border-ui-border pt-1">Líquido</strong>
                      <strong className="border-t border-ui-border pt-1 text-right">{brl(l.net)}</strong>
                    </span>
                  </span>
                </label>
              ))}
              {lease && <p>Ao confirmar, os lançamentos pendentes desta locação são concluídos em {displayDate(movement.date)} e o movimento fica vinculado ao aluguel.</p>}
              {found > 0 && !canEdit && <p>É preciso ter permissão de edição para vincular.</p>}
              {canCreate && (
                <label className="flex items-center gap-3 py-2 font-medium">
                  <input type="radio" name="choice" checked={choice === 'new'} onChange={() => setChoice('new')} />
                  {found ? 'Nenhum corresponde. Criar outro lançamento' : 'Criar lançamento concluído'}
                </label>
              )}
              {!canCreate && !found && <p>Seu grupo não tem permissão para criar lançamentos.</p>}
              {choice === 'new' && canCreate && (
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="grid min-w-0 gap-1 sm:col-span-2">
                    Descrição
                    <input required maxLength={1000} className={fieldClass} value={description} onChange={e => setDescription(e.target.value)} />
                  </label>
                  <label className="grid min-w-0 gap-1">
                    Data do evento
                    <input required type="date" className={fieldClass} value={eventDate} onChange={e => setEventDate(e.target.value)} />
                  </label>
                  <label className="grid min-w-0 gap-1">
                    Data de efetivação
                    <input readOnly type="date" className={fieldClass} value={movement.date} />
                  </label>
                  <Field label="Categoria" required options={review.catalog.categories} value={classification.category_id}
                    onChange={category_id => {
                      if (category_id !== classification.category_id) setClassification({ ...classification, category_id, subcategory_id: null });
                      if (category_id) setError('');
                    }} />
                  <Field label="Subcategoria" options={review.catalog.subcategories.filter(s => s.category_id === classification.category_id)}
                    value={classification.subcategory_id} onChange={v => setClassification({ ...classification, subcategory_id: v || null })} />
                  <Field label="Centro" options={review.catalog.centers} value={classification.center_id}
                    onChange={v => setClassification({ ...classification, center_id: v || null })} />
                  <Field label="Contato" options={review.catalog.suppliers} value={classification.supplier_id}
                    onChange={v => setClassification({ ...classification, supplier_id: v || null })} />
                  {!review.catalog.categories.length && <p className="sm:col-span-2">Nenhuma categoria disponível. Confira o cadastro e as permissões.</p>}
                  {found > 0 && (
                    <label className="flex items-center gap-2 sm:col-span-2">
                      <input type="checkbox" required /> Conferi os possíveis vínculos e este movimento é diferente.
                    </label>
                  )}
                </div>
              )}
              {selected && <p>{pending
                ? 'O lançamento será concluído com efetivação em ' + displayDate(movement.date) + '.'
                : 'O vínculo preserva os valores e as datas do lançamento concluído.'}</p>}
            </fieldset>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={openFinanceButtonClass} disabled={saving} onClick={onClose}>Voltar</button>
              {choice && <button type="submit" disabled={saving} className="rounded-lg bg-brand px-4 py-2 font-medium text-white disabled:opacity-50">
                {saving ? 'Salvando…' : lease ? 'Confirmar repasse' : selected ? (pending ? 'Vincular e concluir' : 'Confirmar vínculo') : 'Criar e vincular'}
              </button>}
            </div>
          </form>
        )}
        {error && <p role="alert" className="text-state-error">{error}</p>}
      </div>
    </OpenFinanceDialog>
  );
}
