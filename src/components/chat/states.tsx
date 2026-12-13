'use client';

/** Estados do assistente: vazio, carregando, erro, não encontrado e limite. */
import { AlertTriangle, Loader2, MessageCircle, RotateCcw, SearchX } from 'lucide-react';
import type { ChatError, ChatPhase } from '@/core/ai/types';
import { SECONDARY_BUTTON } from './styles';

export function EmptyState({ suggestions, onPick, disabled }: {
  suggestions: string[];
  onPick(text: string): void;
  disabled?: boolean;
}) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center p-4 text-center">
      <MessageCircle size={28} aria-hidden="true" className="mb-2 text-content-muted" />
      <p className="text-sm font-medium text-content">Pergunte sobre imóveis, locações e financeiro</p>
      <p className="mt-1 text-sm text-content-muted">
        As respostas usam só os dados do sistema. Não digite CPF ou dados pessoais desnecessários.
      </p>
      {suggestions.length > 0 && (
        <ul className="mt-4 w-full space-y-2">
          {suggestions.map((text) => (
            <li key={text}>
              <button type="button" disabled={disabled} onClick={() => onPick(text)} className={`w-full text-left ${SECONDARY_BUTTON}`}>
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function statusText(phase: ChatPhase | undefined, toolLabel: string | undefined): string {
  if (phase === 'tool') return `${toolLabel ?? 'Consultando dados'}…`;
  if (phase === 'writing') return 'Escrevendo a resposta…';
  return 'Pensando…';
}

export function StreamingStatus({ phase, toolLabel }: { phase?: ChatPhase; toolLabel?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-content-muted">
      <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
      {statusText(phase, toolLabel)}
    </p>
  );
}

export function InlineError({ error, onRetry }: { error: ChatError; onRetry?: () => void }) {
  return (
    <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">
      <p className="flex items-start gap-2">
        <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
        {error.message}
      </p>
      {error.retryable && onRetry && (
        <button type="button" onClick={onRetry} className={`mt-2 inline-flex items-center gap-1.5 ${SECONDARY_BUTTON}`}>
          <RotateCcw size={14} aria-hidden="true" /> Tentar de novo
        </button>
      )}
    </div>
  );
}

export function NotFoundNotice({ criteria }: { criteria: string[] }) {
  return (
    <p className="flex items-start gap-2 text-sm text-content-secondary">
      <SearchX size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>
        Nenhum registro encontrado.
        {criteria.length > 0 && <span className="block text-xs text-content-muted">Busquei em: {criteria.join('; ')}</span>}
      </span>
    </p>
  );
}

export function LimitReachedBanner({ limit }: { limit: ChatError }) {
  const resetAt = limit.resetAt ? new Date(limit.resetAt) : null;
  return (
    <p className="flex items-start gap-2 border-t border-ui-border-soft bg-surface-subtle px-4 py-2 text-sm text-content">
      <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-state-warning" />
      <span>
        {limit.message}
        {resetAt && ` Libera em ${resetAt.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.`}
      </span>
    </p>
  );
}
