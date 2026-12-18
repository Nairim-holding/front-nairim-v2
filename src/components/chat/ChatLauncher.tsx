'use client';

/**
 * Botão flutuante do assistente. O servidor decide se ele aparece (chat
 * configurado, permissão e opt-in). O painel só é carregado no primeiro uso.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { MessageCircle } from 'lucide-react';
import { useAuth } from '@/contexts';
import { getAiChatStatusAction } from '@/server/actions/ai-chat';
import { FOCUS_RING } from './styles';

const loadPanel = () => import('./ChatPanel');
const ChatPanel = dynamic(loadPanel, { ssr: false });
const PANEL_ID = 'ai-chat-panel';

export default function ChatLauncher() {
  const { user } = useAuth();
  // Trocar de usuário ou de empresa descarta a conversa anterior.
  const owner = user ? `${user.company_id}:${user.id}` : '';
  const [visibleFor, setVisibleFor] = useState('');
  const [open, setOpen] = useState(false);
  const [mountedFor, setMountedFor] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const visible = !!owner && visibleFor === owner;

  useEffect(() => {
    if (!owner) return;
    let cancelled = false;
    const refresh = () => getAiChatStatusAction()
      .then((result) => {
        if (!cancelled && result.ok) setVisibleFor(result.data.visible ? owner : '');
      })
      .catch(() => { /* sem o assistente, o resto da tela segue normal */ });
    void refresh();
    window.addEventListener('nairim:ai-models-changed', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('nairim:ai-models-changed', refresh);
    };
  }, [owner]);

  // Reserva espaço no fim das telas para o botão não cobrir a paginação.
  useEffect(() => {
    if (!visible) return;
    document.body.dataset.aiChat = 'on';
    return () => { delete document.body.dataset.aiChat; };
  }, [visible]);

  const close = useCallback(() => {
    setOpen(false);
    // No celular o botão estava escondido: foca depois de ele reaparecer.
    requestAnimationFrame(() => button.current?.focus());
  }, []);

  if (!visible) return null;

  const isOpen = open && mountedFor === owner;

  return (
    <>
      <button
        ref={button}
        type="button"
        data-ai-launcher
        onClick={() => {
          if (isOpen) return close();
          setMountedFor(owner);
          setOpen(true);
        }}
        onMouseEnter={() => void loadPanel()}
        onFocus={() => void loadPanel()}
        aria-label={isOpen ? 'Fechar assistente de dados' : 'Abrir assistente de dados'}
        aria-expanded={isOpen}
        aria-controls={PANEL_ID}
        aria-haspopup="dialog"
        title="Assistente de dados"
        className={`fixed bottom-4 right-4 z-[960] flex h-11 w-11 items-center justify-center rounded-full bg-brand text-white shadow-md transition-colors hover:bg-brand-hover focus-visible:ring-offset-2 sm:bottom-6 sm:right-6 ${isOpen ? 'max-sm:hidden' : ''} ${FOCUS_RING}`}
      >
        <MessageCircle size={20} aria-hidden="true" />
      </button>
      {mountedFor === owner && <ChatPanel key={owner} open={isOpen} onClose={close} />}
    </>
  );
}
