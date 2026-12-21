'use client';

import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { inclusiveDays, localISO, maskDate, parseDateInput, presetRange, presets, type DateRange, type Preset } from './periods';

export interface CalendarPickerProps {
  dateRange: DateRange;
  onChange: (range: DateRange) => void;
  onCancel: () => void;
}

const months = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const display = (iso: string) => iso.split('-').reverse().join('/');
const monthOf = (iso: string) => new Date(iso.slice(0, 7) + '-01T12:00:00');

export default function CalendarPicker({ dateRange, onChange, onCancel }: CalendarPickerProps) {
  const today = localISO(new Date());
  const [month, setMonth] = useState(() => monthOf(dateRange.to || dateRange.from || today));
  const [draft, setDraft] = useState({ from: display(dateRange.from), to: display(dateRange.to) });
  const [active, setActive] = useState<Preset | 'Personalizado'>('Personalizado');
  const firstInput = useRef<HTMLInputElement>(null);
  const from = parseDateInput(draft.from);
  const to = parseDateInput(draft.to);
  const count = inclusiveDays({ from, to });
  const invalid = (draft.from.length === 10 && !from) || (draft.to.length === 10 && !to);
  const error = invalid ? 'Data inválida' : from && to && from > to ? 'Período invertido' : '';
  const year = month.getFullYear();
  const index = month.getMonth();
  const firstYear = Math.max(1000, year - 100);
  const lastYear = Math.min(9999, year + 50);
  const days = new Date(year, index + 1, 0).getDate();

  function choosePreset(preset: Preset | 'Personalizado') {
    setActive(preset);
    if (preset === 'Personalizado') {
      firstInput.current?.select();
      return;
    }
    const range = presetRange(preset);
    setDraft({ from: display(range.from), to: display(range.to) });
    setMonth(monthOf(range.from));
  }

  function chooseDay(iso: string) {
    setActive('Personalizado');
    if (!from || draft.to) setDraft({ from: display(iso), to: '' });
    else if (iso < from) setDraft({ from: display(iso), to: display(from) });
    else setDraft({ from: display(from), to: display(iso) });
  }

  return (
    <div className="text-content">
      <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
        <div className="grid grid-cols-3 gap-1 sm:flex sm:w-32 sm:flex-col sm:border-r sm:border-ui-border-soft sm:pr-3">
          {[...presets, 'Personalizado' as const].map(preset => (
            <button
              type="button"
              key={preset}
              aria-pressed={active === preset}
              onClick={() => choosePreset(preset)}
              className={'rounded-md px-1 py-2 text-[11px] font-medium sm:px-2 sm:text-left sm:text-xs ' +
                (active === preset ? 'bg-brand/10 text-brand' : 'text-content-secondary hover:bg-surface-subtle')}
            >
              {preset}
            </button>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex items-center justify-between text-sm font-semibold">
            <button type="button" aria-label="Mês anterior" disabled={year === 1000 && index === 0} className="rounded-md p-2 hover:bg-surface-subtle" onClick={() => setMonth(new Date(year, index - 1, 1))}>
              <ChevronLeft size={16} />
            </button>
            <select aria-label="Mês" className="cursor-pointer bg-surface py-1" value={index} onChange={e => setMonth(new Date(year, Number(e.target.value), 1))}>
              {months.map((name, i) => <option key={name} value={i}>{name}</option>)}
            </select>
            <select aria-label="Ano" className="cursor-pointer bg-surface py-1" value={year} onChange={e => setMonth(new Date(Number(e.target.value), index, 1))}>
              {Array.from({ length: lastYear - firstYear + 1 }, (_, i) => <option key={i}>{firstYear + i}</option>)}
            </select>
            <button type="button" aria-label="Mês seguinte" disabled={year === 9999 && index === 11} className="rounded-md p-2 hover:bg-surface-subtle" onClick={() => setMonth(new Date(year, index + 1, 1))}>
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {weekdays.map(day => <span key={day} className="py-1 text-center text-xs text-content-muted">{day}</span>)}
            {Array.from({ length: days }, (_, i) => {
              const iso = localISO(new Date(year, index, i + 1));
              const selected = iso === from || iso === to;
              const within = !!from && iso > from && iso < to;
              return (
                <button
                  key={iso}
                  type="button"
                  style={i === 0 ? { gridColumnStart: month.getDay() + 1 } : undefined}
                  aria-label={display(iso)}
                  aria-pressed={selected || within}
                  aria-current={iso === today ? 'date' : undefined}
                  onClick={() => chooseDay(iso)}
                  className={'h-8 rounded-md text-xs font-medium transition-colors sm:h-9 ' +
                    (selected ? 'bg-brand text-content-inverse shadow-sm'
                      : within ? 'bg-brand/15 text-brand hover:bg-brand/25'
                      : iso === today ? 'ring-1 ring-inset ring-brand text-brand hover:bg-surface-subtle'
                      : 'hover:bg-surface-subtle text-content-secondary')}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-center text-xs text-content-muted">
            {from && !draft.to ? 'Selecione a data final' : !count ? 'Selecione a data inicial' : null}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ui-border-soft pt-3">
        <div className="flex items-center gap-1">
          {(['from', 'to'] as const).map(field => (
            <label key={field} className="flex items-center gap-1">
              {field === 'to' && <span aria-hidden="true" className="text-content-muted">–</span>}
              <input
                ref={field === 'from' ? firstInput : undefined}
                type="text"
                aria-label={field === 'from' ? 'Data inicial' : 'Data final'}
                placeholder="DD/MM/AAAA"
                inputMode="numeric"
                className="h-9 w-[92px] rounded-md border border-ui-border bg-surface px-1 text-center text-xs tabular-nums focus:border-brand focus:outline-none"
                value={draft[field]}
                onFocus={e => e.target.select()}
                onChange={e => {
                  const text = maskDate(e.target.value);
                  setDraft({ ...draft, [field]: text });
                  setActive('Personalizado');
                  const iso = parseDateInput(text);
                  if (iso) setMonth(monthOf(iso));
                }}
              />
            </label>
          ))}
        </div>
        <span aria-live="polite" className={error ? 'text-xs text-state-error' : 'text-xs font-medium text-brand'}>
          {error || (count ? count + (count === 1 ? ' dia' : ' dias') : '')}
        </span>
        <div className="ml-auto flex gap-2 text-xs font-semibold">
          <button type="button" className="h-9 rounded-lg border border-ui-border px-3 text-brand hover:bg-surface-subtle" onClick={onCancel}>Cancelar</button>
          <button type="button" className="h-9 rounded-lg bg-brand px-3 text-content-inverse hover:bg-brand-hover disabled:opacity-50" disabled={!count} onClick={() => onChange({ from, to })}>Aplicar</button>
        </div>
      </div>
    </div>
  );
}
