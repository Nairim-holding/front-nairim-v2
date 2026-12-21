'use client';

/**
 * Painel do assistente. No computador é um balão não modal (dá para seguir
 * usando a página), com largura ajustável; abaixo de 640 px vira tela cheia modal.
 *
 * Fica montado depois do primeiro uso, para a conversa sobreviver ao fechar.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { History, Loader2, Maximize2, Minimize2, Power, SquarePen, Trash2, X } from 'lucide-react';
import Popup from '@/components/feedback/ConfirmDialog';
import { useMessageContext } from '@/contexts';
import type { ConversationSummary } from '@/core/ai/types';
import { useChatStream } from '@/hooks/useChatStream';
import { useResizableWidth } from '@/hooks/useResizableWidth';
import {
  acceptAiTermsAction,
  deleteMyAiConversationAction,
  deleteMyAiConversationsAction,
  disableAiAssistantAction,
  getAiChatBootstrapAction,
  listMyAiConversationsAction,
  openMyAiConversationAction,
  type AiChatBootstrap,
} from '@/server/actions/ai-chat';
import { AI_TERMS_VERSION } from '@/shared/data/ai-chat-terms';
import ChatInput from './ChatInput';
import HistoryList from './HistoryList';
import MessageList from './MessageList';
import ResizeHandle from './ResizeHandle';
import TermsGate from './TermsGate';
import { InlineError, LimitReachedBanner } from './states';
import { ICON_BUTTON } from './styles';

const PANEL_ID = 'ai-chat-panel';
const MOBILE = '(max-width: 639px)';
const FOCUSABLE = 'a[href], summary, button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex="0"]';

function useIsMobile(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(MOBILE);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => window.matchMedia(MOBILE).matches,
    () => false,
  );
}

export default function ChatPanel({ open, onClose }: { open: boolean; onClose(): void }) {
  const mobile = useIsMobile();
  const { showMessage } = useMessageContext();
  const chat = useChatStream();
  const size = useResizableWidth();
  const { setLimit } = chat;
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [bootstrap, setBootstrap] = useState<AiChatBootstrap | null>(null);
  const [loadError, setLoadError] = useState('');
  const [confirm, setConfirm] = useState<'delete' | 'delete-one' | 'disable' | null>(null);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [history, setHistory] = useState<ConversationSummary[] | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyBusy, setHistoryBusy] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await getAiChatBootstrapAction();
    if (result.ok) {
      setBootstrap(result.data);
      setLoadError('');
      if (result.data.limit) setLimit(result.data.limit);
    } else {
      setLoadError(result.error);
    }
  }, [setLimit]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const enabled = bootstrap?.enabled === true;

  const loadHistory = useCallback(async () => {
    setHistoryError('');
    const result = await listMyAiConversationsAction();
    if (result.ok) setHistory(result.data);
    else setHistoryError(result.error);
  }, []);

  const toggleHistory = () => {
    if (view === 'history') {
      setView('chat');
      return;
    }
    setView('history');
    setHistory(null);
    void loadHistory();
  };

  const openConversation = async (id: string) => {
    setHistoryBusy(id);
    const result = await openMyAiConversationAction(id);
    setHistoryBusy(null);
    if (!result.ok) {
      showMessage(result.error, 'error');
      void loadHistory();
      return;
    }
    chat.open(id, result.data);
    setView('chat');
  };

  useEffect(() => {
    if (!open) return;
    if (input.current && !input.current.disabled) input.current.focus();
    else panel.current?.focus();
  }, [open, enabled]);

  // Tela cheia: trava a rolagem do fundo e acompanha o teclado virtual.
  useEffect(() => {
    if (!open || !mobile) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const viewport = window.visualViewport;
    const fit = () => {
      const element = panel.current;
      if (!element || !viewport) return;
      element.style.height = `${viewport.height}px`;
      element.style.top = `${viewport.offsetTop}px`;
    };
    fit();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    const element = panel.current;
    return () => {
      document.body.style.overflow = overflow;
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      element?.style.removeProperty('height');
      element?.style.removeProperty('top');
    };
  }, [open, mobile]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (!mobile || event.key !== 'Tab') return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
      .filter(item => item.tagName === 'SUMMARY' || !item.closest('details:not([open])'));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const accept = async () => {
    setBusy(true);
    const result = await acceptAiTermsAction(AI_TERMS_VERSION);
    if (result.ok) await load();
    else showMessage(result.error, 'error');
    setBusy(false);
  };

  const confirmAction = async () => {
    const action = confirm;
    setConfirm(null);
    if (action === 'delete') {
      chat.reset();
      setHistory([]);
      const result = await deleteMyAiConversationsAction();
      showMessage(result.ok ? 'Conversas apagadas.' : result.error, result.ok ? 'success' : 'error');
    } else if (action === 'delete-one' && pendingDelete) {
      const id = pendingDelete;
      setPendingDelete(null);
      setHistoryBusy(id);
      const result = await deleteMyAiConversationAction(id);
      setHistoryBusy(null);
      if (result.ok && id === chat.activeId) chat.reset();
      showMessage(result.ok ? 'Conversa apagada.' : result.error, result.ok ? 'success' : 'error');
      void loadHistory();
    } else if (action === 'disable') {
      chat.reset();
      const result = await disableAiAssistantAction();
      if (result.ok) await load();
      showMessage(result.ok ? 'Assistente desativado nesta empresa.' : result.error, result.ok ? 'success' : 'error');
    }
  };

  const closeOnMobile = mobile ? onClose : undefined;

  if (!open) return null;

  return createPortal(
    <>
      <div
        ref={panel}
        id={PANEL_ID}
        data-ai-panel
        role="dialog"
        aria-modal={mobile}
        aria-labelledby="ai-chat-title"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={`fixed z-[9000] flex flex-col overflow-hidden bg-surface text-content animate-slide-up ${mobile
          ? 'inset-x-0 top-0 h-[100dvh]'
          : 'bottom-20 right-4 h-[min(640px,calc(100dvh-7rem))] rounded-2xl border border-ui-border-soft shadow-2xl sm:right-6'}`}
        style={mobile ? undefined : { width: `min(${size.width}px, calc(100vw - 3rem))` }}
      >
        {!mobile && <ResizeHandle width={size.width} onResize={size.resize} onToggle={size.toggle} />}
        <div className="flex shrink-0 items-start justify-between gap-2 border-b border-ui-border-soft p-3">
          <div className="min-w-0">
            <h2 id="ai-chat-title" className="font-semibold text-content">Assistente de dados</h2>
            <p className="line-clamp-2 break-words text-xs text-content-muted">
              Somente leitura{bootstrap?.companyName ? ` · dados de ${bootstrap.companyName}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center sm:[&>button]:w-8">
            {enabled && (
              <>
                <button
                  type="button"
                  className={ICON_BUTTON}
                  onClick={toggleHistory}
                  aria-label="Conversas anteriores"
                  aria-pressed={view === 'history'}
                  title="Conversas anteriores"
                >
                  <History size={17} aria-hidden="true" />
                </button>
                <button type="button" className={ICON_BUTTON} onClick={() => { chat.reset(); setView('chat'); }} disabled={!chat.messages.length && view === 'chat'} aria-label="Nova conversa" title="Nova conversa">
                  <SquarePen size={17} aria-hidden="true" />
                </button>
                <button type="button" className={ICON_BUTTON} onClick={() => setConfirm('delete')} aria-label="Apagar minhas conversas" title="Apagar minhas conversas">
                  <Trash2 size={17} aria-hidden="true" />
                </button>
                {bootstrap.isAdmin && (
                  <button type="button" className={ICON_BUTTON} onClick={() => setConfirm('disable')} aria-label="Desativar o assistente na empresa" title="Desativar o assistente na empresa">
                    <Power size={17} aria-hidden="true" />
                  </button>
                )}
              </>
            )}
            {!mobile && (
              <button
                type="button"
                className={ICON_BUTTON}
                onClick={size.toggle}
                aria-label={size.expanded ? 'Reduzir a largura' : 'Aumentar a largura'}
                title={size.expanded ? 'Reduzir a largura' : 'Aumentar a largura'}
              >
                {size.expanded ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
              </button>
            )}
            <button type="button" className={ICON_BUTTON} onClick={onClose} aria-label="Fechar assistente" title="Fechar">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {!bootstrap ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-4">
            {loadError
              ? <InlineError error={{ code: 'INTERNAL', message: loadError, retryable: true }} onRetry={() => { setLoadError(''); void load(); }} />
              : <Loader2 size={22} aria-label="Carregando" className="animate-spin text-content-muted motion-reduce:animate-none" />}
          </div>
        ) : !enabled ? (
          <TermsGate isAdmin={bootstrap.isAdmin} busy={busy} onAccept={accept} />
        ) : (
          view === 'history' ? (
            <HistoryList
              items={history}
              error={historyError}
              activeId={chat.activeId}
              busyId={historyBusy}
              onOpen={(id) => { void openConversation(id); }}
              onDelete={(id) => { setPendingDelete(id); setConfirm('delete-one'); }}
              onRetry={() => { setHistory(null); void loadHistory(); }}
            />
          ) : (
          <>
            <MessageList
              messages={chat.messages}
              suggestions={bootstrap.suggestions}
              disabled={!!chat.limit || chat.streaming}
              onPickSuggestion={chat.send}
              onRetry={chat.retry}
              onNavigate={closeOnMobile}
            />
            {chat.limit && <LimitReachedBanner limit={chat.limit} />}
            <ChatInput
              inputRef={input}
              streaming={chat.streaming}
              disabled={!!chat.limit}
              onSubmit={chat.send}
              onStop={chat.stop}
            />
          </>
          )
        )}
      </div>

      <Popup
        visible={confirm !== null}
        title={confirm === 'disable' ? 'Desativar o assistente' : confirm === 'delete-one' ? 'Apagar conversa' : 'Apagar conversas'}
        content={confirm === 'disable'
          ? 'Ninguém desta empresa poderá usar o assistente até um administrador habilitar de novo.'
          : confirm === 'delete-one'
            ? 'Esta conversa será apagada. Não há como desfazer.'
            : 'Todas as suas conversas com o assistente nesta empresa serão apagadas. Não há como desfazer.'}
        onConfirm={confirmAction}
        onCancel={() => { setConfirm(null); setPendingDelete(null); }}
      />
    </>,
    document.body,
  );
}
