'use client';

/**
 * Lista de mensagens com rolagem automática (só quando o usuário já está no
 * fim). O leitor de tela é avisado das fases e da resposta pronta — não de
 * cada pedaço do texto.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import type { ChatMessageView } from '@/hooks/useChatStream';
import MessageBubble from './MessageBubble';
import { EmptyState, statusText } from './states';
import { SECONDARY_BUTTON } from './styles';

interface Props {
  messages: ChatMessageView[];
  suggestions: string[];
  disabled?: boolean;
  onPickSuggestion(text: string): void;
  onRetry(clientMessageId: string): void;
  onNavigate?: () => void;
}

function announcement(message: ChatMessageView | undefined): string {
  if (!message || message.role !== 'assistant') return '';
  if (message.status === 'streaming') return statusText(message.phase, message.toolLabel);
  if (message.status === 'error') return message.error?.message ?? 'Erro.';
  if (message.status === 'aborted') return 'Resposta interrompida.';
  return `Resposta: ${message.text.replace(/\*\*/g, '')}`;
}

export default function MessageList({ messages, suggestions, disabled, onPickSuggestion, onRetry, onNavigate }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const count = messages.length;

  const toEnd = () => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  };

  // Uma pergunta nova sempre leva ao fim.
  useEffect(() => {
    pinned.current = true;
    toEnd();
  }, [count]);

  useEffect(() => {
    if (pinned.current) toEnd();
  }, [messages]);

  const handleScroll = () => {
    const element = scroller.current;
    if (!element) return;
    pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    setAway(!pinned.current);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {count === 0 ? (
          <EmptyState suggestions={suggestions} onPick={onPickSuggestion} disabled={disabled} />
        ) : (
          <ul className="space-y-3 p-3">
            {messages.map((message) => (
              <MessageBubble key={message.id} message={message} onRetry={onRetry} onNavigate={onNavigate} />
            ))}
          </ul>
        )}
      </div>
      {away && count > 0 && (
        <button type="button" onClick={toEnd} className={`absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 shadow-md ${SECONDARY_BUTTON}`}>
          <ArrowDown size={14} aria-hidden="true" /> Ir para o fim
        </button>
      )}
      <p aria-live="polite" className="sr-only">{announcement(messages[count - 1])}</p>
    </div>
  );
}
