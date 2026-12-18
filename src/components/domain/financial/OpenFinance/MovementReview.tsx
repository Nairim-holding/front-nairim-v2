'use client';

import { useEffect, useState } from 'react';
import { usePermissions } from '@/contexts/PermissionsContext';
import { MATCH_DAYS, type Classification, type Decision, type Option, type StatementRow } from '@/core/entities/open-finance-reconciliation';
import { confirmOpenFinanceMovementAction, reviewOpenFinanceMovementAction } from '@/server/actions/open-finance';
import { describeActionError } from '@/shared/actions/action-result';
import { displayDate } from '@/shared/utils/date-utils';
import OpenFinanceDialog, { openFinanceButtonClass, openFinanceInputClass } from '@/components/domain/financial/OpenFinance/OpenFinanceDialog';

// Sem largura fixa, o select cresce até o nome mais longo da lista e o modal ganha rolagem lateral.
const fieldClass = openFinanceInputClass + ' w-full min-w-0 max-w-full';

type Review =Extract<Awaited<ReturnType<typeof reviewOpenFinanceMovementAction>>, { ok: true }>['data'];
interface Props {
  movement: StatementRow;
  institution: Option;
  onClose: () => void;
  onSaved: (transaction: { id: string; description: string }) => void;
}

function Field({ label, options, value, onChange, required }: {
  label: string; options: Option[]; value: string | null; onChange: (value: string) => void; required?: boolean;
}) {
  return (
    <label className="grid min-w-0 gap-1">
      {label}
      <select required={required} value={value ?? ''} className={fieldClass} onChange={e => onChange(e.target.value)}>
        <option value="">{required ? 'Selecione' : 'Nenhum'}</option>
        {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </label>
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
        if (preferred && canEdit) setChoice(preferred.id);
        else if (!candidates.length && canCreate) setChoice('new');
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
            if (choice === 'new' && canCreate) void save({
              kind: 'create', eventDate, description, classification, reviewedIds: review.candidates.map(c => c.id),
            });
          }}>
            <p className="text-content-muted">
              {review.ai ? 'Análise com DeepSeek.' : 'Análise local, sem IA.'} Confira as sugestões antes de confirmar.
            </p>
            <fieldset disabled={saving} className="min-w-0 space-y-2">
              <legend className="mb-1 font-semibold">{review.candidates.length ? 'Possíveis vínculos' : 'Nenhum lançamento compatível'}</legend>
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
                      {blocked && 'Conclua a transferência em Lançamentos antes de vincular.'}
                    </span>
                  </label>
                );
              })}
              {review.candidates.length > 0 && !canEdit && <p>É preciso ter permissão de edição para vincular.</p>}
              {canCreate && (
                <label className="flex items-center gap-3 py-2 font-medium">
                  <input type="radio" name="choice" checked={choice === 'new'} onChange={() => setChoice('new')} />
                  {review.candidates.length ? 'Nenhum corresponde. Criar outro lançamento' : 'Criar lançamento concluído'}
                </label>
              )}
              {!canCreate && !review.candidates.length && <p>Seu grupo não tem permissão para criar lançamentos.</p>}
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
                    onChange={category_id => setClassification({ ...classification, category_id, subcategory_id: null })} />
                  <Field label="Subcategoria" options={review.catalog.subcategories.filter(s => s.category_id === classification.category_id)}
                    value={classification.subcategory_id} onChange={v => setClassification({ ...classification, subcategory_id: v || null })} />
                  <Field label="Centro" options={review.catalog.centers} value={classification.center_id}
                    onChange={v => setClassification({ ...classification, center_id: v || null })} />
                  <Field label="Contato" options={review.catalog.suppliers} value={classification.supplier_id}
                    onChange={v => setClassification({ ...classification, supplier_id: v || null })} />
                  {!review.catalog.categories.length && <p className="sm:col-span-2">Nenhuma categoria disponível. Confira o cadastro e as permissões.</p>}
                  {review.candidates.length > 0 && (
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
                {saving ? 'Salvando…' : selected ? (pending ? 'Vincular e concluir' : 'Confirmar vínculo') : 'Criar e vincular'}
              </button>}
            </div>
          </form>
        )}
        {error && <p role="alert" className="text-state-error">{error}</p>}
      </div>
    </OpenFinanceDialog>
  );
}
