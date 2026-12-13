'use client';

import { Info, RotateCcw } from 'lucide-react';
import { blocksInput, type ChatMessageView } from '@/hooks/useChatStream';
import DataBlockView, { SourceNote } from './DataBlockView';
import MessageContent from './MessageContent';
import { InlineError, NotFoundNotice, StreamingStatus } from './states';
import { SECONDARY_BUTTON } from './styles';

interface Props {
  message: ChatMessageView;
  onRetry(clientMessageId: string): void;
  onNavigate?: () => void;
}

export default function MessageBubble({ message, onRetry, onNavigate }: Props) {
  if (message.role === 'user') {
    return (
      <li className="flex flex-col items-end">
        <span className="sr-only">Você perguntou:</span>
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl border border-brand/20 bg-brand/10 px-3 py-2 text-sm text-content">
          {message.text}
        </p>
        {message.maskedInput?.length ? (
          <p className="mt-1 max-w-[85%] text-right text-xs text-content-muted">
            Removido antes do envio: {message.maskedInput.join(', ')}.
          </p>
        ) : null}
      </li>
    );
  }

  const streaming = message.status === 'streaming';
  // A fonte aparece mesmo quando a consulta não gerou tabela.
  const withoutBlock = message.sources.filter((source) => !message.blocks.some((block) => block.source.label === source.label));

  return (
    <li aria-busy={streaming} className="min-w-0 space-y-2 rounded-2xl bg-surface-subtle p-3">
      <span className="sr-only">Assistente respondeu:</span>
      {message.blocks.map((block) => <DataBlockView key={block.id} block={block} onNavigate={onNavigate} />)}
      {message.text && <MessageContent text={message.text} onNavigate={onNavigate} />}
      {streaming && (!message.text || message.phase !== 'writing') && (
        <StreamingStatus phase={message.phase} toolLabel={message.toolLabel} />
      )}
      {message.answerKind === 'NOT_FOUND'
        ? <NotFoundNotice criteria={message.sources.map((source) => source.label)} />
        : withoutBlock.map((source) => <SourceNote key={source.label} source={source} onNavigate={onNavigate} />)}
      {message.grounding === 'UNVERIFIED' && (
        <p className="flex items-center gap-1.5 text-xs text-content-secondary">
          <Info size={13} aria-hidden="true" className="shrink-0 text-state-warning" />
          {message.blocks.length ? 'Confira os valores na tabela.' : 'Não foi possível conferir os valores desta resposta.'}
        </p>
      )}
      {message.status === 'aborted' && <p className="text-xs text-content-muted">Resposta interrompida.</p>}
      {message.status === 'error' && message.error && (blocksInput(message.error) ? (
        // Sem repetir a frase do limite, que está na faixa acima do campo.
        <div className="flex flex-wrap items-center gap-2 text-xs text-content-muted">
          <p>Pergunta não enviada.</p>
          {message.error.retryable && (
            <button type="button" onClick={() => onRetry(message.clientMessageId)} className={`inline-flex items-center gap-1.5 ${SECONDARY_BUTTON}`}>
              <RotateCcw size={14} aria-hidden="true" /> Tentar de novo
            </button>
          )}
        </div>
      ) : (
        <InlineError error={message.error} onRetry={() => onRetry(message.clientMessageId)} />
      ))}
    </li>
  );
}
