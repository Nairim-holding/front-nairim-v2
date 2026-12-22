'use client';

/**
 * Painel do agente do WhatsApp: a pessoa conecta o próprio número pelo QR Code e
 * pergunta na conversa com ela mesma. O administrador vê quem mais conectou.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Loader2, RefreshCw, Unlink, X } from 'lucide-react';
import { FOCUS_RING, ICON_BUTTON, SECONDARY_BUTTON } from '@/components/chat/styles';
import Popup from '@/components/feedback/ConfirmDialog';
import { useMessageContext } from '@/contexts';
import { connectWhatsappAction, disconnectWhatsappAction, getWhatsappPanelAction, type WhatsappPanelData } from '@/server/actions/whatsapp-agent';
import type { ActionResult } from '@/shared/actions/action-result';
import { formatPhone } from '@/utils/formatters';
import WhatsappIcon from './WhatsappIcon';

const POLL_MS = 4000;
const PRIMARY = `inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#128C4A] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0F7540] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const SECONDARY = `inline-flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-50 ${SECONDARY_BUTTON}`;

/** Telefone com DDI; número brasileiro sai como (14) 99999-9999. */
function showPhone(phone: string): string {
  return phone.startsWith('55') && phone.length >= 12 ? formatPhone(phone.slice(2)) : `+${phone}`;
}

const STATUS: Record<WhatsappPanelData['status'], { label: string; dot: string }> = {
  none: { label: 'Seu WhatsApp não está conectado', dot: 'bg-state-warning' },
  pairing: { label: 'Aguardando a leitura do QR Code', dot: 'bg-state-warning' },
  reconnecting: { label: 'Reconectando', dot: 'bg-state-warning' },
  connected: { label: 'Conectado', dot: 'bg-state-success' },
  disconnected: { label: 'Desconectado', dot: 'bg-state-error' },
  unavailable: { label: 'Serviço do WhatsApp sem resposta', dot: 'bg-state-error' },
};

/** Sem `userId`, é o próprio número. */
interface Confirm { userId?: string; name?: string }

interface Props {
  id: string;
  onClose(): void;
  onConnectedChange(connected: boolean): void;
}

export default function WhatsappPanel({ id, onClose, onConnectedChange }: Props) {
  const { showMessage } = useMessageContext();
  const panel = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<WhatsappPanelData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await getWhatsappPanelAction();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError('');
      setData(result.data);
      onConnectedChange(result.data.aiEnabled && result.data.status === 'connected');
    } catch {
      setError('Não foi possível carregar o agente do WhatsApp.');
    }
  }, [onConnectedChange]);

  useEffect(() => {
    void load();
    panel.current?.focus();
  }, [load]);

  const waiting = data?.status === 'pairing' || data?.status === 'reconnecting';

  useEffect(() => {
    if (!waiting) return;
    let cancelled = false;
    let timer = setTimeout(async function tick() {
      if (!document.hidden) await load();
      if (!cancelled) timer = setTimeout(tick, POLL_MS);
    }, POLL_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [waiting, load]);

  async function run(action: () => Promise<ActionResult<null>>, success?: string): Promise<void> {
    setBusy(true);
    try {
      const result = await action();
      if (!result.ok) showMessage(result.error, 'error');
      else if (success) showMessage(success, 'success');
    } catch {
      showMessage('Não foi possível concluir. Tente de novo.', 'error');
    } finally {
      await load();
      setBusy(false);
    }
  }

  const disconnect = async () => {
    const target = confirm;
    setConfirm(null);
    if (!target) return;
    if (!target.userId) setAccepted(false);
    await run(() => disconnectWhatsappAction(target.userId), 'WhatsApp desconectado.');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose();
  };

  const canPair = data?.aiEnabled && (data.status === 'none' || data.status === 'disconnected');

  return createPortal(
    <>
      <div
        ref={panel}
        id={id}
        role="dialog"
        aria-labelledby="whatsapp-agent-title"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="fixed inset-x-3 bottom-3 z-[9000] flex max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-surface text-content shadow-2xl animate-slide-up focus:outline-none motion-reduce:animate-none sm:inset-x-auto sm:bottom-[8.5rem] sm:right-6 sm:max-h-[calc(100dvh-10rem)] sm:w-[22.5rem]"
      >
        <div className="flex shrink-0 items-start justify-between gap-2 border-b border-ui-border-soft p-3">
          <div className="min-w-0">
            <h2 id="whatsapp-agent-title" className="flex items-center gap-2 font-semibold">
              <WhatsappIcon size={18} className="shrink-0 text-[#128C4A]" />
              Agente no WhatsApp
            </h2>
            <p className="text-xs text-content-muted">Pergunte pelo celular. Somente leitura.</p>
          </div>
          <button type="button" className={ICON_BUTTON} onClick={onClose} aria-label="Fechar" title="Fechar">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm">
          {!data ? (
            error ? (
              <div className="space-y-3 text-center">
                <p role="alert" className="text-state-error">{error}</p>
                <button type="button" className={SECONDARY} onClick={() => { setError(''); void load(); }}>
                  <RefreshCw size={15} aria-hidden="true" /> Tentar de novo
                </button>
              </div>
            ) : (
              <div className="flex justify-center py-6">
                <Loader2 size={22} aria-label="Carregando" className="animate-spin text-content-muted motion-reduce:animate-none" />
              </div>
            )
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <p className="flex min-w-0 items-center gap-2" role="status">
                  <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS[data.status].dot}`} />
                  <span className="min-w-0">
                    <span className="font-medium">{STATUS[data.status].label}</span>
                    {data.phone && <span className="block text-xs text-content-muted">Seu número: {showPhone(data.phone)}</span>}
                  </span>
                </p>
                {data.status !== 'none' && (
                  <button type="button" className={`shrink-0 rounded text-xs text-content-secondary underline underline-offset-2 hover:text-content disabled:opacity-50 ${FOCUS_RING}`} onClick={() => setConfirm({})} disabled={busy}>
                    {data.status === 'pairing' ? 'Cancelar' : 'Desconectar'}
                  </button>
                )}
              </div>

              {!data.aiEnabled && (
                <p className="rounded-xl bg-surface-subtle p-3 text-content-secondary">
                  O agente usa o assistente de dados, que não está habilitado nesta empresa.
                  {data.isAdmin && ' Abra o botão de chat logo abaixo e aceite os termos.'}
                </p>
              )}

              {canPair && (
                <div className="space-y-3">
                  <p className="text-content-secondary">
                    Conecte o seu WhatsApp e pergunte na conversa com você mesmo, a <strong className="font-medium text-content">Mensagens para mim</strong>. A resposta chega ali, só para você.
                  </p>
                  <p className="text-content-secondary sm:hidden">Abra esta tela no computador: o celular precisa ler um QR Code.</p>
                  <label className="flex items-start gap-2 text-xs text-content-secondary">
                    <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} className={`mt-0.5 h-4 w-4 shrink-0 accent-brand ${FOCUS_RING}`} />
                    <span>
                      Estou ciente de que tudo o que eu escrever nessa conversa, inclusive anotações, vira pergunta para a IA, e de que as respostas, com nomes e valores, ficam no meu WhatsApp.
                      As outras conversas não são lidas. A conexão não usa a API oficial, e o WhatsApp pode desconectar ou bloquear o número.
                    </span>
                  </label>
                  <button type="button" className={PRIMARY} disabled={!accepted || busy} onClick={() => void run(() => connectWhatsappAction(true))}>
                    {busy && <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
                    {busy ? 'Gerando QR Code' : 'Conectar meu WhatsApp'}
                  </button>
                </div>
              )}

              {data.status === 'pairing' && (
                <div className="space-y-3">
                  <div className="mx-auto flex h-56 w-56 items-center justify-center rounded-xl border border-ui-border-soft bg-white p-2">
                    {data.qrCode
                      // eslint-disable-next-line @next/next/no-img-element -- data URL que muda a cada leitura
                      ? <img src={data.qrCode} alt="QR Code para conectar o seu WhatsApp" className="h-full w-full" />
                      : <Loader2 size={22} aria-label="Gerando QR Code" className="animate-spin text-neutral-500 motion-reduce:animate-none" />}
                  </div>
                  <ol className="list-decimal space-y-1 pl-5 text-content-secondary">
                    <li>Abra o WhatsApp no seu celular.</li>
                    <li>Toque em <strong className="font-medium text-content">Aparelhos conectados</strong> e em <strong className="font-medium text-content">Conectar um aparelho</strong>.</li>
                    <li>Aponte a câmera para o código. Ele se renova sozinho.</li>
                  </ol>
                </div>
              )}

              {data.status === 'connected' && data.aiEnabled && data.phone && (
                <div className="space-y-3">
                  <p className="text-content-secondary">
                    Escreva a pergunta na conversa com você mesmo. Exemplo: <q>Quais contratos vencem nos próximos 30 dias?</q>
                  </p>
                  <a className={PRIMARY} target="_blank" rel="noopener noreferrer" href={`https://wa.me/${data.phone}`}>
                    Abrir a conversa <ExternalLink size={15} aria-hidden="true" />
                  </a>
                </div>
              )}

              {data.others.length > 0 && (
                <section aria-labelledby="whatsapp-agent-people">
                  <h3 id="whatsapp-agent-people" className="mb-1 text-xs font-medium text-content-muted">Outras pessoas da empresa ({data.others.length})</h3>
                  <ul className="divide-y divide-ui-border-soft">
                    {data.others.map((person) => (
                      <li key={person.userId} className="flex items-center justify-between gap-2 py-1.5">
                        <span className="min-w-0">
                          <span className="block truncate">{person.name}</span>
                          <span className="block text-xs text-content-muted">{showPhone(person.phone)}{!person.connected && ' · desconectado'}</span>
                        </span>
                        <button
                          type="button"
                          className={ICON_BUTTON}
                          disabled={busy}
                          onClick={() => setConfirm({ userId: person.userId, name: person.name })}
                          aria-label={`Desconectar ${person.name}`}
                          title="Desconectar"
                        >
                          <Unlink size={16} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {error && <p role="alert" className="text-xs text-state-error">{error}</p>}
            </>
          )}
        </div>
      </div>

      <Popup
        visible={confirm !== null}
        title="Desconectar o WhatsApp"
        content={`${confirm?.name ? `O WhatsApp de ${confirm.name} deixa` : 'Seu WhatsApp deixa'} de receber respostas do agente. Para voltar, será preciso ler um novo QR Code.`}
        onConfirm={() => void disconnect()}
        onCancel={() => setConfirm(null)}
      />
    </>,
    document.body,
  );
}
