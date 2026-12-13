'use client';

/** Conversas anteriores do usuário: abrir uma continua de onde parou; a lixeira apaga só aquela. */
import { Loader2, Trash2 } from 'lucide-react';
import type { ConversationSummary } from '@/core/ai/types';
import { InlineError } from './states';
import { ICON_BUTTON } from './styles';

interface Props {
  /** `null` enquanto carrega. */
  items: ConversationSummary[] | null;
  error: string;
  activeId: string | null;
  busyId: string | null;
  onOpen(id: string): void;
  onDelete(id: string): void;
  onRetry(): void;
}

const formatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export default function HistoryList({ items, error, activeId, busyId, onOpen, onDelete, onRetry }: Props) {
  if (error) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        <InlineError error={{ code: 'INTERNAL', message: error, retryable: true }} onRetry={onRetry} />
      </div>
    );
  }
  if (!items) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        <Loader2 size={22} aria-label="Carregando conversas" className="animate-spin text-content-muted motion-reduce:animate-none" />
      </div>
    );
  }
  if (!items.length) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-center">
        <p className="text-sm text-content-muted">Você ainda não tem conversas anteriores.</p>
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <p className="px-3 pt-3 text-xs text-content-muted">Conversas anteriores, da mais recente para a mais antiga.</p>
      <ul className="space-y-1 p-2">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-1">
            <button
              type="button"
              disabled={busyId === item.id}
              onClick={() => onOpen(item.id)}
              aria-current={item.id === activeId ? 'true' : undefined}
              className={`min-w-0 flex-1 rounded-xl border px-3 py-2 text-left transition-colors hover:bg-surface-subtle disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${item.id === activeId ? 'border-brand/40 bg-surface-subtle' : 'border-ui-border-soft bg-surface'}`}
            >
              <span className="line-clamp-2 break-words text-sm text-content">{item.title}</span>
              <span className="mt-0.5 block text-xs text-content-muted">{formatter.format(new Date(item.lastMessageAt))}</span>
            </button>
            <button
              type="button"
              className={ICON_BUTTON}
              disabled={busyId === item.id}
              onClick={() => onDelete(item.id)}
              aria-label={`Apagar a conversa: ${item.title}`}
              title="Apagar esta conversa"
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
