'use client';

/**
 * Ícone do WhatsApp logo acima do botão do assistente. O servidor decide se ele
 * aparece; o painel só é carregado no primeiro uso.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { FOCUS_RING } from '@/components/chat/styles';
import { useAuth } from '@/contexts';
import { getWhatsappStatusAction, type WhatsappStatus } from '@/server/actions/whatsapp-agent';
import WhatsappIcon from './WhatsappIcon';

const loadPanel = () => import('./WhatsappPanel');
const WhatsappPanel = dynamic(loadPanel, { ssr: false });
const PANEL_ID = 'whatsapp-agent-panel';

export default function WhatsappLauncher() {
  const { user } = useAuth();
  // Trocar de usuário ou de empresa descarta o estado anterior.
  const owner = user ? `${user.company_id}:${user.id}` : '';
  const [status, setStatus] = useState<(WhatsappStatus & { owner: string }) | null>(null);
  const [openFor, setOpenFor] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const visible = !!owner && status?.owner === owner && status.visible;
  const open = visible && openFor === owner;

  useEffect(() => {
    if (!owner) return;
    let cancelled = false;
    getWhatsappStatusAction()
      .then((result) => { if (!cancelled && result.ok) setStatus({ ...result.data, owner }); })
      .catch(() => { /* sem o agente, o resto da tela segue normal */ });
    return () => { cancelled = true; };
  }, [owner]);

  // Reserva espaço no fim das telas para os dois botões não cobrirem a paginação.
  useEffect(() => {
    if (!visible) return;
    document.body.dataset.whatsappAgent = 'on';
    return () => { delete document.body.dataset.whatsappAgent; };
  }, [visible]);

  const close = useCallback(() => {
    setOpenFor('');
    requestAnimationFrame(() => button.current?.focus());
  }, []);
  const setConnected = useCallback((connected: boolean) => {
    setStatus((current) => (current && current.connected !== connected ? { ...current, connected } : current));
  }, []);

  if (!visible) return null;
  const label = `Agente no WhatsApp (${status.connected ? 'conectado' : 'não conectado'})`;

  return (
    <>
      <button
        ref={button}
        type="button"
        data-ai-launcher
        onClick={() => (open ? close() : setOpenFor(owner))}
        onMouseEnter={() => void loadPanel()}
        onFocus={() => void loadPanel()}
        aria-label={label}
        aria-expanded={open}
        aria-controls={PANEL_ID}
        aria-haspopup="dialog"
        title={label}
        className={`fixed bottom-[4.5rem] right-4 z-[960] flex h-11 w-11 items-center justify-center rounded-full bg-[#128C4A] text-white shadow-md transition-colors hover:bg-[#0F7540] focus-visible:ring-offset-2 sm:bottom-20 sm:right-6 ${FOCUS_RING}`}
      >
        <WhatsappIcon size={22} />
        <span
          aria-hidden="true"
          className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface ${status.connected ? 'bg-state-success' : 'bg-state-warning'}`}
        />
      </button>
      {open && <WhatsappPanel key={owner} id={PANEL_ID} onClose={close} onConnectedChange={setConnected} />}
    </>
  );
}
