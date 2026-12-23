'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import type { OpenFinanceConnectionView, OpenFinanceProfile, OpenFinanceSource } from '@/core/entities/open-finance';
import { describeActionError, type ActionResult } from '@/shared/actions/action-result';
import {
  attachOpenFinanceItemAction, disconnectOpenFinanceAction, getOpenFinanceConnectionAction,
  selectOpenFinanceAccountAction, startOpenFinanceAction,
} from '@/server/actions/open-finance';
import OpenFinanceDialog, { openFinanceButtonClass, openFinanceInputClass } from '@/components/domain/financial/OpenFinance/OpenFinanceDialog';

type WidgetItem = { id: string };
type WidgetOptions = {
  connectToken: string;
  connectorIds: number[];
  updateItem?: string;
  includeSandbox: boolean;
  products: string[];
  onEvent: (event: { event: string; item?: WidgetItem }) => void;
  onSuccess: (result: { item: WidgetItem }) => void;
  onError: (error: { data?: { item?: WidgetItem } }) => void;
  onClose: () => void;
};

const getWidget = () => (window as Window & { PluggyConnect?: new (options: WidgetOptions) => { init(): void } }).PluggyConnect;

export default function OpenFinanceConnectionDialog({ onClose, canEdit }: { onClose: () => void; canEdit: boolean }) {
  const [view, setView] = useState<{ enabled: boolean; source: OpenFinanceSource; connection: OpenFinanceConnectionView | null }>();
  const [chosenProfile, setProfile] = useState<OpenFinanceProfile>();
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [widgetReady, setWidgetReady] = useState(false);
  const [widgetOpen, setWidgetOpen] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [recoveryId, setRecoveryId] = useState('');
  const pendingItem = useRef<{ id: string; operation: Promise<ActionResult<null>> } | null>(null);
  const dialogContent = useRef<HTMLDivElement>(null);

  const read = useCallback(async () => {
    const result = await getOpenFinanceConnectionAction();
    if (result.ok) setView(result.data);
    else setError(describeActionError(result));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getOpenFinanceConnectionAction().then((result) => {
      if (cancelled) return;
      if (result.ok) setView(result.data);
      else setError(describeActionError(result));
    }).catch(() => { if (!cancelled) setError('Não foi possível consultar a conexão.'); });
    return () => { cancelled = true; };
  }, []);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch {
      setError('Não foi possível concluir a operação. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  function attach(item: WidgetItem) {
    if (pendingItem.current?.id === item.id) return pendingItem.current.operation;
    const operation = attachOpenFinanceItemAction(item.id).then((result) => {
      if (!result.ok && pendingItem.current?.id === item.id) pendingItem.current = null;
      return result;
    }).catch(() => {
      if (pendingItem.current?.id === item.id) pendingItem.current = null;
      return { ok: false, error: 'Não foi possível salvar a autorização.', status: 503 } as const;
    });
    pendingItem.current = { id: item.id, operation };
    return operation;
  }

  function launch() {
    return run(async () => {
      const Widget = getWidget();
      if (!Widget) {
        setError('O conector bancário não carregou. Reabra o Open Finance para tentar novamente.');
        return;
      }
      const result = await startOpenFinanceAction(profile);
      if (!result.ok) { setError(describeActionError(result)); return; }
      await read();
      const handleSuccess = async (item: WidgetItem) => {
        const attachment = await attach(item);
        if (!attachment.ok) setError(describeActionError(attachment));
        await read();
      };
      const widget = new Widget({
        connectToken: result.data.token,
        connectorIds: result.data.connectorIds,
        updateItem: result.data.itemId ?? undefined,
        includeSandbox: false,
        products: ['ACCOUNTS', 'TRANSACTIONS'],
        onEvent: ({ event, item }) => { if (event === 'ITEM_RESPONSE' && item) void attach(item); },
        onSuccess: ({ item }) => { void handleSuccess(item).catch(() => setError('Atualize a conexão para continuar.')); },
        onError: ({ data }) => {
          if (data?.item) void handleSuccess(data.item).catch(() => setError('Atualize a conexão para continuar.'));
          setError('A autorização bancária ainda não foi concluída. Confira o banco ou tente novamente.');
        },
        onClose: () => {
          setWidgetOpen(false);
          void read().catch(() => setError('Atualize a conexão para continuar.'));
        },
      });
      setWidgetOpen(true);
      const dialog = dialogContent.current?.closest('dialog');
      dialog?.close();
      try {
        widget.init();
      } catch {
        setWidgetOpen(false);
        dialog?.showModal();
        setError('Não foi possível abrir a autorização bancária.');
      }
    });
  }

  useEffect(() => {
    if (widgetOpen) return;
    const dialog = dialogContent.current?.closest('dialog');
    if (dialog && !dialog.open) dialog.showModal();
  }, [widgetOpen]);

  function bindAccount() {
    return run(async () => {
      const result = await selectOpenFinanceAccountAction(selected);
      if (!result.ok) { setError(describeActionError(result)); return; }
      setSelected('');
      await read();
    });
  }

  function disconnect() {
    return run(async () => {
      const result = await disconnectOpenFinanceAction();
      if (!result.ok) { setError(describeActionError(result)); return; }
      pendingItem.current = null;
      setSelected('');
      setRecoveryId('');
      setConfirmDisconnect(false);
      await read();
    });
  }

  const connection = view?.connection;
  const showConnect = !connection || connection.status === 'draft' || connection.status === 'pending' || connection.status === 'reauthorize';
  const viaMeuPluggy = (connection?.source ?? view?.source) === 'meu-pluggy';
  const canChooseProfile = !connection || connection.status === 'draft';
  const profile = canChooseProfile ? chosenProfile ?? connection?.profile ?? 'PJ' : connection.profile;

  return (
    <OpenFinanceDialog title="Open Finance" onClose={onClose}>
      <div ref={dialogContent} className="space-y-4 text-sm">
        {view?.enabled && canEdit && (
          <Script
            src="https://cdn.pluggy.ai/pluggy-connect/v2.8.2/pluggy-connect.js"
            onReady={() => setWidgetReady(true)}
            onError={() => setError('Não foi possível carregar a janela de autorização bancária.')}
          />
        )}
        {error && <p role="alert" className="text-state-error">{error}</p>}
        {!view && <p role="status" className="text-content-muted">{error ? 'Falha ao consultar a conexão.' : 'Consultando conexão…'}</p>}
        {view && !view.enabled && <p className="text-content-muted">Open Finance ainda não foi configurado neste ambiente.</p>}
        {view?.enabled && (
          <>
            <p className="text-content-muted">
              Modo {viaMeuPluggy ? 'grátis (Meu Pluggy)' : 'pago (direto no banco)'}, definido em Configurações.
            </p>
            {connection && !canChooseProfile && (
              <p className="font-semibold">
                {connection.bankName && `${connection.bankName} · `}
                {connection.profile === 'PJ' ? 'Pessoa jurídica (PJ)' : 'Pessoa física (PF)'}
              </p>
            )}
            {canEdit && !canChooseProfile && showConnect && viaMeuPluggy && (
              <p className="text-content-muted">Se a autorização não foi concluída ou venceu, desconecte e conecte novamente pelo Meu Pluggy.</p>
            )}
            {canEdit && !canChooseProfile && showConnect && !viaMeuPluggy && (
              <p className="text-content-muted">Para trocar entre PF e PJ, desconecte e conecte novamente.</p>
            )}
            {connection?.status === 'connected' && connection.account && (
              <>
                <p>{connection.account.name}{connection.account.suffix && ` · final ${connection.account.suffix}`}</p>
                <p className="text-content-muted">{viaMeuPluggy
                  ? 'O Meu Pluggy atualiza o extrato sozinho uma vez por dia.'
                  : connection.nextAutoSyncAt
                  ? `Próxima atualização prevista a partir de ${new Date(connection.nextAutoSyncAt).toLocaleString('pt-BR')}`
                  : 'A Pluggy não informou uma próxima sincronização automática.'}</p>
              </>
            )}
            {connection?.status === 'pending' && <p role="status">Aguardando a autorização ou o primeiro extrato do banco.</p>}
            {connection?.status === 'reauthorize' && <p role="status">O banco precisa autorizar o acesso novamente.</p>}
            {!canEdit && (connection?.status === 'select-account' || showConnect) && <p>Um usuário com permissão de edição precisa concluir a conexão.</p>}
            {canEdit && showConnect && (canChooseProfile || !viaMeuPluggy) && (
              <div className="flex flex-wrap items-end gap-3">
                {canChooseProfile && (
                  <label className="grid gap-1">
                    Titular da conta
                    <select className={openFinanceInputClass} value={profile} onChange={(event) => setProfile(event.target.value === 'PF' ? 'PF' : 'PJ')}>
                      <option value="PJ">Pessoa jurídica (PJ)</option>
                      <option value="PF">Pessoa física (PF)</option>
                    </select>
                  </label>
                )}
                <button type="button" className={openFinanceButtonClass} disabled={busy || !widgetReady} onClick={() => void launch()}>
                  {connection?.status === 'reauthorize' ? 'Autorizar novamente' : connection?.status === 'pending' ? 'Retomar autorização'
                    : viaMeuPluggy ? 'Conectar pelo Meu Pluggy' : 'Conectar banco'}
                </button>
                {viaMeuPluggy && (
                  <p className="basis-full text-content-muted">
                    Antes, o titular precisa conectar o banco em{' '}
                    <a href="https://meu.pluggy.ai" target="_blank" rel="noopener noreferrer" className="underline">meu.pluggy.ai</a>.
                    Depois, volte aqui e entre com a mesma conta.
                  </p>
                )}
                {profile === 'PJ' && !viaMeuPluggy && (
                  <p className="basis-full text-content-muted">O banco pede o CPF de quem representa a empresa, além do CNPJ.</p>
                )}
              </div>
            )}
            {canEdit && connection?.status === 'select-account' && (
              <div className="flex flex-wrap items-end gap-3">
                <label className="grid gap-1">
                  Conta para consultar
                  <select value={selected} onChange={(event) => setSelected(event.target.value)} className={openFinanceInputClass}>
                    <option value="">Selecione uma conta</option>
                    {connection.accounts.map((account) => (
                      <option key={account.id} value={account.id}>{account.name}{account.suffix && ` · final ${account.suffix}`}</option>
                    ))}
                  </select>
                </label>
                <button type="button" className={openFinanceButtonClass} disabled={busy || !selected} onClick={() => void bindAccount()}>Vincular conta</button>
              </div>
            )}
            {canEdit && connection?.status === 'draft' && (
              <details>
                <summary className="cursor-pointer text-content-muted">Retomar com o código da autorização</summary>
                <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const result = await attachOpenFinanceItemAction(recoveryId.trim());
                    if (!result.ok) { setError(describeActionError(result)); return; }
                    setRecoveryId('');
                    await read();
                  });
                }}>
                  <label className="grid gap-1">
                    Código da conexão na Pluggy
                    <input required className={openFinanceInputClass} maxLength={36} value={recoveryId} onChange={(event) => setRecoveryId(event.target.value)} />
                  </label>
                  <button type="submit" className={openFinanceButtonClass} disabled={busy}>Retomar</button>
                </form>
              </details>
            )}
            {connection && (
              <div className="flex flex-wrap items-center gap-2 border-t border-ui-border pt-4">
                <button type="button" className={openFinanceButtonClass} disabled={busy} onClick={() => void run(read)}>Consultar status</button>
                {canEdit && !confirmDisconnect && <button type="button" className={openFinanceButtonClass} disabled={busy} onClick={() => setConfirmDisconnect(true)}>Desconectar</button>}
                {canEdit && confirmDisconnect && (
                  <>
                    <span>Encerrar o acesso ao extrato desta conta? Os lançamentos continuam, mas os vínculos com o extrato serão desfeitos.</span>
                    <button type="button" className={openFinanceButtonClass} disabled={busy} onClick={() => void disconnect()}>Confirmar</button>
                    <button type="button" className={openFinanceButtonClass} disabled={busy} onClick={() => setConfirmDisconnect(false)}>Cancelar</button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </OpenFinanceDialog>
  );
}
