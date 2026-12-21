'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Bot, ChevronDown, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { ENV_PROFILE, type DailyUsage, type ModelOption, type ModelUsage } from '@/core/ai/model-profiles';
import { AI_PROVIDER_IDS, AI_PROVIDERS, providerName, type AiProviderId } from '@/core/ai/providers';
import {
  chooseAiModelAction, getAiModelsAction, getDeepSeekBalanceAction, registerAiModelAction, removeAiModelAction,
} from '@/server/actions/ai-models';
import { describeActionError, type ActionResult } from '@/shared/actions/action-result';

type Data = NonNullable<Extract<Awaited<ReturnType<typeof getAiModelsAction>>, { ok: true }>['data']>;
type Admin = NonNullable<Data['admin']>;
type Balance = Extract<Awaited<ReturnType<typeof getDeepSeekBalanceAction>>, { ok: true }>['data'];
type Save = (request: () => Promise<ActionResult<null>>, message: string) => Promise<boolean>;

const input = 'min-w-0 w-full rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm text-content placeholder:text-content-placeholder focus:border-brand focus:outline-none';
const button = 'inline-flex items-center justify-center gap-2 rounded-lg border border-ui-border px-3 py-2 text-sm font-medium hover:bg-surface-subtle disabled:opacity-50';
const ghost = 'inline-flex items-center justify-center rounded-lg p-2 text-content-muted hover:bg-surface-subtle hover:text-content disabled:opacity-50';
const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const card = 'min-w-0 rounded-xl border border-ui-border bg-surface p-4';
const eyebrow = 'text-xs font-medium text-content-muted';

const number = (value: number) => value.toLocaleString('pt-BR');
const compact = (value: number) => value.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
/** Centavos para valores a partir de 1; abaixo disso, 3 algarismos significativos (gastos de IA são frações de centavo). */
const money = (value: number, currency = 'USD') => value.toLocaleString('pt-BR', {
  style: 'currency', currency,
  ...(value === 0 || Math.abs(value) >= 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 }),
});
const micros = (value: number) => money(value / 1e6);
const tokens = (u: ModelUsage) => u.hits + u.misses + u.output;
const shortDay = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
const name = (option: ModelOption) => option.label + ' · ' + option.model;

function ProviderBadge({ provider }: { provider: string }) {
  return <span className="shrink-0 rounded-full bg-surface-subtle px-2 py-0.5 text-xs text-content-secondary">{providerName(provider)}</span>;
}

function Stat({ label, value, children, action }: { label: string; value: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={card + ' flex flex-col gap-1'}>
      <div className="flex items-center justify-between gap-2">
        <span className={eyebrow}>{label}</span>
        {action}
      </div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      {children && <div className="text-xs text-content-secondary">{children}</div>}
    </div>
  );
}

/** Saldo da conta DeepSeek: o único provedor que informa saldo pela API. */
function BalanceStat({ options, initialId }: { options: ModelOption[]; initialId: string }) {
  const [profile, setProfile] = useState(initialId);
  const [balance, setBalance] = useState<Balance>();
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const frame = requestAnimationFrame(async () => {
      try {
        const result = await getDeepSeekBalanceAction(profile);
        if (cancelled) return;
        if (result.ok) setBalance(result.data);
        else setError(describeActionError(result));
      } catch {
        if (!cancelled) setError('Não foi possível carregar o saldo da DeepSeek.');
      }
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [profile, refresh]);

  function reload(id: string) {
    setBalance(undefined);
    setError('');
    setProfile(id);
    setRefresh(n => n + 1);
  }

  const main = balance?.balances.find(b => b.currency === 'USD') ?? balance?.balances[0];
  const loading = !balance && !error;
  return (
    <Stat
      label="Saldo DeepSeek"
      value={error ? <span className="text-sm font-normal text-state-error" role="alert">{error}</span>
        : loading ? <span className="inline-block h-8 w-28 animate-pulse rounded bg-surface-subtle" role="status" aria-label="Consultando saldo" />
          : main ? money(main.total, main.currency) : <span className="text-sm font-normal">Nenhum saldo informado</span>}
      action={
        <div className="flex items-center gap-1">
          {options.length > 1 && (
            <select aria-label="Conta consultada" className="max-w-36 truncate rounded-md border border-ui-border bg-surface px-1.5 py-1 text-xs"
              value={profile} onChange={e => reload(e.target.value)}>
              {options.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          )}
          <button type="button" className={ghost + ' p-1'} onClick={() => reload(profile)} disabled={loading}
            aria-label="Atualizar saldo" title="Atualizar saldo">
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
          </button>
        </div>
      }
    >
      {balance && main && (
        <>
          {!balance.available && <p className="text-state-error">Saldo insuficiente para novas chamadas.</p>}
          <p>Recargas {money(main.paid, main.currency)} · Promocional {money(main.granted, main.currency)}</p>
          {main.capacity && main.total > 0 && (
            <p title={'Na tarifa atual deste modelo. Consulta em ' + new Date(balance.checkedAt).toLocaleString('pt-BR') + '. Chaves da mesma conta compartilham o saldo.'}>
              ≈ {compact(main.capacity.input)} tokens de entrada ou {compact(main.capacity.output)} de saída
            </p>
          )}
        </>
      )}
    </Stat>
  );
}

function MonthStat({ usage }: { usage: Admin['usage'] }) {
  const spent = usage.month.costMicros;
  const share = usage.cap ? Math.min(1, spent / usage.cap) : 0;
  return (
    <Stat label="Gasto este mês" value={micros(spent)}>
      {usage.cap !== null ? (
        <div className="space-y-1.5">
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-subtle" role="progressbar" aria-label="Uso do limite mensal"
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
            <div className={'h-full rounded-full ' + (share >= 0.9 ? 'bg-state-error' : share >= 0.7 ? 'bg-state-warning' : 'bg-brand')}
              style={{ width: Math.max(share * 100, spent ? 2 : 0) + '%' }} />
          </div>
          <p>{micros(Math.max(0, usage.cap - spent))} disponíveis de {micros(usage.cap)}</p>
        </div>
      ) : <p>Sem limite mensal no sistema</p>}
    </Stat>
  );
}

/** Uma série só (cor da marca): sem legenda; o detalhe de cada dia aparece ao passar o mouse. */
function DailyChart({ days }: { days: DailyUsage[] }) {
  const [metric, setMetric] = useState<'cost' | 'tokens'>('cost');
  const [hover, setHover] = useState<number | null>(null);
  const value = (d: DailyUsage) => metric === 'cost' ? d.costMicros : d.tokens;
  const format = (n: number) => metric === 'cost' ? micros(n) : number(n) + ' tokens';
  const max = Math.max(...days.map(value), 0);
  const total = days.reduce((sum, d) => sum + value(d), 0);
  const peak = days.reduce((best, d) => value(d) > value(best) ? d : best, days[0]);
  const shown = hover !== null ? days[hover] : null;

  return (
    <div className={card + ' space-y-3'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">Últimos 30 dias</h3>
          <p className="text-xs text-content-muted tabular-nums">Total de {format(total)}</p>
        </div>
        <div role="group" aria-label="Medida do gráfico" className="inline-flex rounded-lg bg-surface-subtle p-0.5 text-xs">
          {([['cost', 'Gasto'], ['tokens', 'Tokens']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={metric === id} onClick={() => setMetric(id)}
              className={'rounded-md px-2.5 py-1 font-medium ' + (metric === id ? 'bg-surface text-content shadow-sm' : 'text-content-muted hover:text-content')}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {max === 0 ? (
        <p className="py-8 text-center text-content-muted">Nenhum uso nos últimos 30 dias.</p>
      ) : (
        <div>
          <div className="relative h-28" onMouseLeave={() => setHover(null)} role="img"
            aria-label={'Uso diário nos últimos 30 dias: total de ' + format(total) + '; maior dia ' + shortDay(peak.day) + ' com ' + format(value(peak)) + '.'}>
            <div className="absolute inset-x-0 top-0 border-t border-dashed border-ui-border-soft" aria-hidden />
            <span className="absolute right-0 -top-4 text-[10px] text-content-muted tabular-nums" aria-hidden>{format(max)}</span>
            <div className="absolute inset-0 flex items-end gap-0.5 border-b border-ui-border" aria-hidden>
              {days.map((d, i) => {
                const v = value(d);
                return (
                  <div key={d.day} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
                    <div className={'w-full rounded-t ' + (v ? (hover === i ? 'bg-brand-hover' : 'bg-brand') : '')}
                      style={{ height: v ? Math.max(v / max * 100, 3) + '%' : 0 }} />
                  </div>
                );
              })}
            </div>
            {shown && hover !== null && (
              <div className="pointer-events-none absolute bottom-full z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-ui-border bg-surface px-2.5 py-1.5 text-xs shadow-md tabular-nums"
                style={{ left: Math.min(Math.max((hover + 0.5) / days.length * 100, 12), 88) + '%' }}>
                <p className="font-medium">{shortDay(shown.day)}</p>
                <p>{micros(shown.costMicros)} · {number(shown.tokens)} tokens</p>
              </div>
            )}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-content-muted tabular-nums" aria-hidden>
            <span>{shortDay(days[0].day)}</span>
            <span>{shortDay(days[Math.floor(days.length / 2)].day)}</span>
            <span>Hoje</span>
          </div>
        </div>
      )}
    </div>
  );
}

function UsageDetails({ usage }: { usage: Admin['usage'] }) {
  const periods = [['Hoje', usage.today], ['Este mês', usage.month], ['Histórico', usage.total]] as const;
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-medium text-content-secondary hover:text-content">
        <ChevronDown size={16} className="transition-transform group-open:rotate-180" /> Detalhes de tokens por período
      </summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead className="text-xs text-content-muted">
            <tr>
              <th className="py-2 text-left font-medium">Período</th>
              {['Chamadas', 'Entrada', 'Em cache¹', 'Saída', 'Gasto'].map(title => <th className="px-3 font-medium" key={title}>{title}</th>)}
            </tr>
          </thead>
          <tbody>
            {periods.map(([period, data]) => (
              <tr key={period} className="border-t border-ui-border">
                <th scope="row" className="py-2 pr-4 text-left font-medium">{period}</th>
                {[data.calls, data.hits + data.misses, data.hits, data.output].map((n, i) => <td key={i} className="px-3">{number(n)}</td>)}
                <td className="pl-3 font-medium">{micros(data.costMicros)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-content-muted">¹ Já incluídos na entrada. Inclui chat e Open Finance em todos os modelos da empresa, no horário de Brasília. Modelos sem preço não entram no gasto.</p>
      </div>
    </details>
  );
}

function RegisterForm({ admin, hasDefault, busy, save, onClose }: {
  admin: Admin; hasDefault: boolean; busy: boolean; save: Save; onClose: () => void;
}) {
  const [provider, setProvider] = useState<AiProviderId>('deepseek');
  const [useServerKey, setUseServerKey] = useState(hasDefault);
  const info = AI_PROVIDERS[provider];
  const serverKey = provider === 'deepseek' && hasDefault && useServerKey;
  const blocked = !serverKey && !admin.canStoreKeys;

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? '').trim();
    const priceIn = text('priceInput');
    const priceOut = text('priceOutput');
    const ok = await save(() => registerAiModelAction({
      label: text('label'), provider, model: text('model'),
      apiKey: serverKey ? undefined : text('apiKey'),
      baseUrl: info.baseUrl ? undefined : text('baseUrl'),
      price: priceIn && priceOut ? { input: Number(priceIn.replace(',', '.')), output: Number(priceOut.replace(',', '.')) } : undefined,
    }), 'Modelo disponível para os usuários da empresa.');
    if (ok) onClose();
  }

  return (
    <form onSubmit={register} autoComplete="off" className="rounded-xl border border-ui-border bg-surface-subtle/50 p-4">
      <div className="mb-4 flex items-center justify-between">
        <h4 className="font-semibold">Novo modelo</h4>
        <button type="button" className={ghost} onClick={onClose} aria-label="Fechar"><X size={16} /></button>
      </div>
      <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1">Provedor
          <select className={input} value={provider} onChange={e => setProvider(e.target.value as AiProviderId)}>
            {AI_PROVIDER_IDS.map(id => <option key={id} value={id}>{AI_PROVIDERS[id].name}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1">Modelo
          <input name="model" key={provider} className={input} required maxLength={80} spellCheck={false} list="ai-model-suggestions"
            placeholder={info.models[0] ? 'Ex. ' + info.models[0] : 'Nome do modelo na API'} />
          <datalist id="ai-model-suggestions">{info.models.map(m => <option key={m} value={m} />)}</datalist>
        </label>
        {!info.baseUrl && (
          <label className="grid min-w-0 gap-1 sm:col-span-2">URL da API
            <input name="baseUrl" type="url" className={input} required maxLength={200} spellCheck={false} placeholder="https://api.exemplo.com/v1" />
            <span className="text-xs text-content-muted">Endereço base compatível com a API da OpenAI (o sistema chama /chat/completions). Só HTTPS.</span>
          </label>
        )}
        <label className="grid min-w-0 gap-1">Nome visível aos usuários
          <input name="label" className={input} minLength={2} maxLength={60} required placeholder="Ex. Análise detalhada" />
        </label>
        {provider === 'deepseek' && hasDefault && (
          <label className="grid min-w-0 gap-1">Credencial
            <select className={input} value={useServerKey ? 'env' : 'new'} onChange={e => setUseServerKey(e.target.value === 'env')}>
              <option value="env">Usar a chave do servidor</option>
              <option value="new">Informar outra chave</option>
            </select>
          </label>
        )}
        {!serverKey && (admin.canStoreKeys ? (
          <label className="grid min-w-0 gap-1">Chave da API
            <input name="apiKey" type="password" autoComplete="new-password" spellCheck={false} required className={input} maxLength={512}
              placeholder={info.keyPlaceholder} />
          </label>
        ) : <p className="self-end text-state-error">Configure AI_KEYS_ENCRYPTION_KEY no servidor para guardar chaves.</p>)}
        {provider !== 'deepseek' && (
          <details className="sm:col-span-2" open={false}>
            <summary className="cursor-pointer text-sm font-medium text-content-secondary hover:text-content">Preço por 1 milhão de tokens (opcional)</summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1">Entrada (US$)
                <input name="priceInput" inputMode="decimal" pattern="\d+([.,]\d+)?" className={input} placeholder="0,25" />
              </label>
              <label className="grid min-w-0 gap-1">Saída (US$)
                <input name="priceOutput" inputMode="decimal" pattern="\d+([.,]\d+)?" className={input} placeholder="2,00" />
              </label>
            </div>
            <p className="mt-2 text-xs text-content-muted">Sem preço, o consumo deste modelo não entra no gasto estimado nem no limite mensal.</p>
          </details>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
          <p className="text-xs text-content-muted">
            O cadastro faz uma chamada de teste ao provedor. A chave fica criptografada e não é exibida depois.
            {!info.webSearch && ' A pesquisa na internet do assistente só existe nos modelos da DeepSeek.'}
          </p>
          <div className="flex gap-2">
            <button type="button" className={button} onClick={onClose}>Cancelar</button>
            <button type="submit" className={primary} disabled={blocked}>{busy ? 'Validando…' : 'Validar e cadastrar'}</button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}

function ManageModels({ options, admin, busy, save }: { options: ModelOption[]; admin: Admin; busy: boolean; save: Save }) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState('');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Modelos da empresa</h3>
        {!adding && <button type="button" disabled={busy} className={button} onClick={() => setAdding(true)}><Plus size={16} /> Cadastrar modelo</button>}
      </div>
      {adding && <RegisterForm admin={admin} hasDefault={options.some(p => p.id === ENV_PROFILE)} busy={busy} save={save} onClose={() => setAdding(false)} />}
      <ul className="divide-y divide-ui-border rounded-xl border border-ui-border">
        {options.map(p => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="font-medium">{p.label}</span>
              <span className="break-all text-content-secondary">{p.model}</span>
              <ProviderBadge provider={p.provider} />
              {!p.priced && <span className="rounded-full bg-state-warning/10 px-2 py-0.5 text-xs text-state-warning" title="O consumo não entra no gasto estimado nem no limite mensal.">Sem preço</span>}
            </div>
            {p.id === ENV_PROFILE ? <span className="text-xs text-content-muted">Configurado no servidor</span>
              : removing === p.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-content-secondary">Remover para todos? A chave continua válida no provedor.</span>
                  <button type="button" className={button} disabled={busy} onClick={() => setRemoving('')}>Cancelar</button>
                  <button type="button" className={button + ' text-state-error'} disabled={busy}
                    onClick={() => void save(() => removeAiModelAction(p.id), 'Modelo removido.')}>Remover</button>
                </div>
              ) : (
                <button type="button" className={ghost} disabled={busy} onClick={() => setRemoving(p.id)} aria-label={'Remover ' + p.label} title="Remover">
                  <Trash2 size={16} />
                </button>
              )}
          </li>
        ))}
        {!options.length && <li className="px-4 py-6 text-center text-content-muted">Nenhum modelo cadastrado.</li>}
      </ul>
    </div>
  );
}

function AdminPanel({ data, admin, current, busy, save }: { data: Data; admin: Admin; current?: ModelOption; busy: boolean; save: Save }) {
  const deepseek = useMemo(() => data.options.filter(p => AI_PROVIDERS[p.provider].balance), [data.options]);
  const balanceId = current && AI_PROVIDERS[current.provider].balance ? current.id : deepseek[0]?.id;
  const { usage } = admin;
  return (
    <div className="space-y-5">
      <div className={'grid gap-3 sm:grid-cols-2 ' + (balanceId ? 'lg:grid-cols-3' : '')}>
        {balanceId && <BalanceStat key={balanceId + ':' + deepseek.length} initialId={balanceId} options={deepseek} />}
        <MonthStat usage={usage} />
        <Stat label="Hoje" value={micros(usage.today.costMicros)}>
          {number(usage.today.calls)} {usage.today.calls === 1 ? 'chamada' : 'chamadas'} · {number(tokens(usage.today))} tokens
        </Stat>
      </div>
      <DailyChart days={usage.daily} />
      <UsageDetails usage={usage} />
      <ManageModels admin={admin} options={data.options} busy={busy} save={save} />
    </div>
  );
}

export default function AiModelSettings() {
  const [data, setData] = useState<Data | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const result = await getAiModelsAction();
    if (!result.ok) throw new Error(describeActionError(result));
    setData(result.data);
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => { void load().catch(() => setError('Não foi possível carregar os modelos de IA.')); });
    return () => cancelAnimationFrame(frame);
  }, [load]);

  const save: Save = async (request, success) => {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const result = await request();
      if (!result.ok) { setError(describeActionError(result)); return false; }
      window.dispatchEvent(new Event('nairim:ai-models-changed'));
      await load();
      setMessage(success);
      return true;
    } catch {
      setError('Não foi possível atualizar os modelos. Recarregue a página para conferir.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (data === null || (!data && !error)) return null;
  const current = data?.options.find(p => p.id === data.currentId);
  return (
    <section aria-label="Assistente de IA" className="min-w-0 space-y-5 rounded-2xl border border-ui-border bg-surface p-4 text-sm text-content shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-brand/10 p-2 text-brand"><Bot size={22} /></div>
          <div>
            <h2 className="text-lg font-semibold">Assistente de IA</h2>
            <p className="text-content-secondary">Modelo usado no chat e na análise do extrato.</p>
          </div>
        </div>
        {data && (current && data.options.length > 1 ? (
          <label className="flex min-w-0 items-center gap-2">
            <span className="text-content-secondary">Meu modelo</span>
            <select className={input + ' sm:w-auto'} disabled={busy} value={current.id} onChange={e => {
              const id = e.target.value;
              void save(() => chooseAiModelAction(id), 'Modelo atualizado para as próximas solicitações.');
            }}>
              {data.options.map(p => <option value={p.id} key={p.id}>{name(p)} ({providerName(p.provider)})</option>)}
            </select>
          </label>
        ) : current ? (
          <div className="flex min-w-0 items-center gap-2">
            <span className="break-all font-medium">{name(current)}</span>
            <ProviderBadge provider={current.provider} />
          </div>
        ) : <p className="font-medium">Nenhum modelo disponível</p>)}
      </div>
      {message && <p role="status" className="text-state-success">{message}</p>}
      {error && <p role="alert" className="text-state-error">{error}</p>}
      {data?.admin && <AdminPanel data={data} admin={data.admin} current={current} busy={busy} save={save} />}
    </section>
  );
}
