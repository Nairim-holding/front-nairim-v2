'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Landmark } from 'lucide-react';
import type { OpenFinanceSettings as Settings, OpenFinanceSource } from '@/core/entities/open-finance';
import { useMessageContext } from '@/contexts/MessageContext';
import { getOpenFinanceSettingsAction, saveOpenFinanceSourceAction } from '@/server/actions/open-finance';
import { describeActionError } from '@/shared/actions/action-result';

const options: { source: OpenFinanceSource; title: string; text: string }[] = [
  {
    source: 'bank',
    title: 'Pago (direto no banco)',
    text: 'A conta é conectada pelo próprio sistema e o extrato tem o botão "Atualizar agora". Exige o plano pago da Pluggy.',
  },
  {
    source: 'meu-pluggy',
    title: 'Grátis (Meu Pluggy)',
    text: 'O titular conecta o banco em meu.pluggy.ai e autoriza o sistema. O extrato atualiza sozinho uma vez por dia. A Pluggy oferece este modo para uso pessoal.',
  },
];

export default function OpenFinanceSettings() {
  const { showMessage } = useMessageContext();
  const [settings, setSettings] = useState<Settings>();
  const [chosen, setChosen] = useState<OpenFinanceSource>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void getOpenFinanceSettingsAction().then((result) => {
      if (cancelled) return;
      if (result.ok) setSettings(result.data);
      else setError(describeActionError(result));
    }).catch(() => { if (!cancelled) setError('Não foi possível consultar o modo do Open Finance.'); });
    return () => { cancelled = true; };
  }, []);

  const selected = chosen ?? settings?.source;

  async function save() {
    if (!selected) return;
    setSaving(true);
    try {
      const result = await saveOpenFinanceSourceAction(selected);
      if (!result.ok) { showMessage(describeActionError(result), 'error'); return; }
      setSettings(result.data);
      setChosen(undefined);
      showMessage('Modo do Open Finance salvo.', 'success');
    } catch {
      showMessage('Não foi possível salvar o modo do Open Finance.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="w-full min-w-0 overflow-hidden rounded-2xl border border-ui-border bg-surface shadow-sm">
      <div className="flex items-start gap-3 border-b border-ui-border-soft p-5 sm:p-6">
        <div className="rounded-xl bg-brand/10 p-3 text-brand"><Landmark size={22} /></div>
        <div>
          <h2 className="text-lg font-semibold text-content">Open Finance</h2>
          <p className="mt-1 text-sm text-content-secondary">Escolha como esta empresa recebe o extrato do banco.</p>
        </div>
      </div>
      <div className="space-y-4 p-5 text-sm sm:p-6">
        {error && <p role="alert" className="text-state-error">{error}</p>}
        {!settings && !error && <p role="status" className="text-content-muted">Consultando…</p>}
        {settings && !settings.enabled && <p className="text-content-muted">O Open Finance ainda não foi configurado neste ambiente.</p>}
        {settings?.enabled && (
          <>
            <fieldset disabled={saving || settings.connected} className="grid gap-3 lg:grid-cols-2">
              <legend className="sr-only">Modo do Open Finance</legend>
              {options.map(({ source, title, text }) => (
                <label key={source} className={`flex gap-3 rounded-xl border p-4 ${selected === source ? 'border-brand bg-brand/5' : 'border-ui-border'} ${settings.connected ? '' : 'cursor-pointer'}`}>
                  <input type="radio" name="open-finance-source" value={source} checked={selected === source}
                    onChange={() => setChosen(source)} className="mt-1 accent-brand" />
                  <span>
                    <span className="font-semibold text-content">{title}</span>
                    <span className="mt-1 block text-content-secondary">{text}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {settings.connected ? (
              <p className="text-content-secondary">
                Há uma conta conectada. Para trocar o modo, desconecte-a em{' '}
                <Link href="/dashboard/instituicoes-financeiras?openFinance=1" className="text-brand underline">Instituições Financeiras → Open Finance</Link>.
              </p>
            ) : (
              <button type="button" onClick={() => void save()} disabled={saving || selected === settings.source}
                className="inline-flex items-center justify-center rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60">
                {saving ? 'Salvando…' : 'Salvar'}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
