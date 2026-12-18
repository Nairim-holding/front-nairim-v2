'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bot, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { DEEPSEEK_MODELS, ENV_PROFILE, type ModelOption, type ModelUsage } from '@/core/ai/model-profiles';
import {
  chooseAiModelAction, getAiModelsAction, getDeepSeekBalanceAction, registerAiModelAction, removeAiModelAction,
} from '@/server/actions/ai-models';
import { describeActionError, type ActionResult } from '@/shared/actions/action-result';

type Data = NonNullable<Extract<Awaited<ReturnType<typeof getAiModelsAction>>, { ok: true }>['data']>;
type Admin = NonNullable<Data['admin']>;
type Balance = Extract<Awaited<ReturnType<typeof getDeepSeekBalanceAction>>, { ok: true }>['data'];
const input = 'min-w-0 w-full rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm text-content';
const button = 'inline-flex items-center justify-center gap-2 rounded-lg border border-ui-border px-3 py-2 text-sm font-medium hover:bg-surface-subtle disabled:opacity-50';
const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const number = (value: number) => value.toLocaleString('pt-BR');
const money = (value: number, currency = 'USD') => value.toLocaleString('pt-BR', {
  style: 'currency', currency, maximumFractionDigits: 6,
});
const name = (option: ModelOption) => option.label + ' · ' + option.model;

function UsageRow({ period, data }: { period: string; data: ModelUsage }) {
  return (
    <tr className="border-t border-ui-border">
      <th scope="row" className="py-3 pr-4 text-left font-medium">{period}</th>
      {[data.calls, data.hits + data.misses, data.hits, data.output, data.hits + data.misses + data.output].map((n, i) =>
        <td key={i} className="px-3">{number(n)}</td>)}
      <td className="pl-3 font-medium">{money(data.costMicros / 1e6)}</td>
    </tr>
  );
}

function Usage({ usage }: { usage: Admin['usage'] }) {
  const periods = [['Hoje', usage.today], ['Este mês', usage.month], ['Histórico', usage.total]] as const;
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">Consumo da empresa no Nairim</h3>
      <div className="divide-y divide-ui-border tabular-nums lg:hidden">
        {periods.map(([period, data]) => (
          <details key={period} className="py-2">
            <summary className="cursor-pointer">
              <span className="font-medium">{period}</span>
              <span className="mt-1 flex flex-wrap justify-between gap-1">
                <span>{number(data.hits + data.misses + data.output)} tokens</span>
                <span>Gasto estimado de {money(data.costMicros / 1e6)}</span>
              </span>
            </summary>
            <dl className="mt-2 grid grid-cols-2 gap-1 text-content-secondary">
              <dt>Chamadas</dt><dd className="text-right">{number(data.calls)}</dd>
              <dt>Entrada</dt><dd className="text-right">{number(data.hits + data.misses)}</dd>
              <dt>Em cache¹</dt><dd className="text-right">{number(data.hits)}</dd>
              <dt>Saída</dt><dd className="text-right">{number(data.output)}</dd>
            </dl>
          </details>
        ))}
      </div>
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead className="text-xs text-content-muted">
            <tr>
              <th className="py-2 text-left">Período</th>
              {['Chamadas', 'Entrada', 'Em cache¹', 'Saída', 'Tokens totais'].map(title => <th className="px-3" key={title}>{title}</th>)}
              <th className="pl-3">Gasto estimado</th>
            </tr>
          </thead>
          <tbody>
            {periods.map(([period, data]) => <UsageRow key={period} period={period} data={data} />)}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-content-muted">¹ Os tokens em cache já estão incluídos na entrada. Inclui chat e Open Finance em todos os modelos da empresa. Horário de Brasília.</p>
      {usage.cap !== null && (
        <p className="text-sm">Limite mensal no Nairim de {money(usage.cap / 1e6)} · <strong>{money(Math.max(0, usage.cap - usage.month.costMicros) / 1e6)} disponíveis</strong></p>
      )}
    </div>
  );
}

function AccountBalance({ options, initialId }: { options: ModelOption[]; initialId: string }) {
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

  return (
    <div className="space-y-3 rounded-xl bg-surface-subtle p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Saldo da conta DeepSeek</h3>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select aria-label="Consultar saldo pelo modelo" className={input + ' sm:w-auto'} value={profile} onChange={e => reload(e.target.value)}>
            {options.map(p => <option key={p.id} value={p.id}>{name(p)}</option>)}
          </select>
          <button type="button" className={button} onClick={() => reload(profile)} disabled={!balance && !error}>
            <RefreshCw size={14} /> Atualizar saldo
          </button>
        </div>
      </div>
      {error && <p role="alert" className="text-state-error">{error}</p>}
      {!balance && !error && <p role="status">Consultando a DeepSeek…</p>}
      {balance && (
        <>
          {!balance.available && <p className="text-state-error">A DeepSeek informou saldo insuficiente para chamadas.</p>}
          {!balance.balances.length && <p>Nenhum saldo informado.</p>}
          {balance.balances.map(b => (
            <div key={b.currency} className="space-y-2">
              <p className="text-2xl font-semibold tabular-nums">{money(b.total, b.currency)}</p>
              <p>Recargas de {money(b.paid, b.currency)} · Créditos promocionais de {money(b.granted, b.currency)}</p>
              {b.capacity && b.total > 0 && <p>Na tarifa atual deste modelo, o saldo equivale a cerca de{' '}
                <strong>{number(b.capacity.input)}</strong> tokens só de entrada sem cache ou <strong>{number(b.capacity.output)}</strong> só de saída.
              </p>}
            </div>
          ))}
          <p className="text-xs text-content-muted">Consulta em {new Date(balance.checkedAt).toLocaleString('pt-BR')}. Chaves da mesma conta compartilham o saldo, inclusive com outros sistemas.</p>
        </>
      )}
    </div>
  );
}

type Save = (request: () => Promise<ActionResult<null>>, message: string) => Promise<boolean>;

function ManageModels({ options, admin, busy, save }: { options: ModelOption[]; admin: Admin; busy: boolean; save: Save }) {
  const hasDefault = options.some(p => p.id === ENV_PROFILE);
  const [adding, setAdding] = useState(false);
  const [useNewKey, setUseNewKey] = useState(!hasDefault);
  const [removing, setRemoving] = useState('');

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const ok = await save(() => registerAiModelAction({
      label: form.get('label'), model: form.get('model'), apiKey: useNewKey ? form.get('apiKey') : undefined,
    }), 'Modelo disponível para os usuários da empresa.');
    if (ok) setAdding(false);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Modelos da empresa</h3>
        {!adding && <button type="button" disabled={busy} className={button} onClick={() => setAdding(true)}><Plus size={16} /> Cadastrar modelo</button>}
      </div>
      {options.map(p => (
        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-ui-border pt-3">
          <span className="break-all">{name(p)}</span>
          {p.id === ENV_PROFILE ? <span className="text-xs text-content-muted">Configurado no servidor</span>
            : removing === p.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <span>Remover para todos da empresa? A chave continuará válida na DeepSeek.</span>
                <button type="button" className={button} disabled={busy} onClick={() => setRemoving('')}>Cancelar</button>
                <button type="button" className={button + ' text-state-error'} disabled={busy}
                  onClick={() => void save(() => removeAiModelAction(p.id), 'Modelo removido.')}>Confirmar remoção</button>
              </div>
            ) : <button type="button" className={button} disabled={busy} onClick={() => setRemoving(p.id)}><Trash2 size={14} /> Remover</button>}
        </div>
      ))}
      {adding && (
        <form onSubmit={register} autoComplete="off" className="rounded-xl border border-ui-border p-4">
          <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1">Nome visível aos usuários
              <input name="label" className={input} minLength={2} maxLength={60} required placeholder="Ex. Análise detalhada" />
            </label>
            <label className="grid min-w-0 gap-1">Modelo DeepSeek
              <select name="model" className={input}>{DEEPSEEK_MODELS.map(m => <option key={m}>{m}</option>)}</select>
            </label>
            <label className="grid min-w-0 gap-1">Credencial
              <select className={input} value={useNewKey ? 'new' : 'env'} onChange={e => setUseNewKey(e.target.value === 'new')}>
                {hasDefault && <option value="env">Usar chave do servidor</option>}
                <option value="new">Cadastrar outra chave</option>
              </select>
            </label>
            {useNewKey && (admin.canStoreKeys ? (
              <label className="grid min-w-0 gap-1">Chave da API DeepSeek
                <input name="apiKey" type="password" autoComplete="new-password" spellCheck={false} required className={input} maxLength={512} />
              </label>
            ) : <p className="self-end">Configure AI_KEYS_ENCRYPTION_KEY no servidor para guardar novas chaves.</p>)}
            <p className="text-content-muted sm:col-span-2">O cadastro valida o modelo na DeepSeek. As chaves inseridas aqui ficam criptografadas e não são exibidas depois.</p>
            <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
              <button type="button" className={button} onClick={() => setAdding(false)}>Cancelar</button>
              <button type="submit" className={primary} disabled={useNewKey && !admin.canStoreKeys}>{busy ? 'Validando…' : 'Validar e cadastrar'}</button>
            </div>
          </fieldset>
        </form>
      )}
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
            <p className="text-content-secondary">Seu modelo para o chat e a análise do extrato nesta empresa.</p>
          </div>
        </div>
        {data && (current && data.options.length > 1 ? (
          <label className="grid min-w-0 gap-1">Meu modelo
            <select className={input} disabled={busy} value={current.id} onChange={e => {
              const id = e.target.value;
              void save(() => chooseAiModelAction(id), 'Modelo atualizado para as próximas solicitações.');
            }}>
              {data.options.map(p => <option value={p.id} key={p.id}>{name(p)}</option>)}
            </select>
          </label>
        ) : <p className="break-all font-medium">{current ? name(current) : 'Nenhum modelo disponível'}</p>)}
      </div>
      {message && <p role="status" className="text-state-success">{message}</p>}
      {data?.admin && (
        <>
          <Usage usage={data.admin.usage} />
          {current && <AccountBalance key={current.id + ':' + data.options.length} initialId={current.id} options={data.options} />}
          <ManageModels admin={data.admin} options={data.options} busy={busy} save={save} />
        </>
      )}
      {error && <p role="alert" className="text-state-error">{error}</p>}
    </section>
  );
}
