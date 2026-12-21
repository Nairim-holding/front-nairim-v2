'use client';

/** Opt-in por empresa: o administrador lê os termos e habilita o assistente. */
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AI_TERMS } from '@/shared/data/ai-chat-terms';
import { FOCUS_RING, PRIMARY_BUTTON } from './styles';

export function TermsContent() {
  return AI_TERMS.map((term) => (
    <section key={term.title}>
      <h3 className="text-sm font-semibold text-content">{term.title}</h3>
      <p className="mt-0.5 text-sm text-content-secondary">{term.text}</p>
    </section>
  ));
}

export default function TermsGate({ isAdmin, busy, onAccept }: { isAdmin: boolean; busy: boolean; onAccept(): void }) {
  const [accepted, setAccepted] = useState(false);

  if (!isAdmin) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-medium text-content">O assistente não está habilitado para esta empresa.</p>
        <p className="mt-1 text-sm text-content-muted">Peça a um administrador para habilitar.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div tabIndex={0} aria-label="Termos do assistente" role="region" className={`min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 ${FOCUS_RING}`}>
        <p className="text-sm text-content-secondary">
          Para usar o assistente nesta empresa, leia e aceite os termos abaixo.
        </p>
        <TermsContent />
      </div>
      <div className="shrink-0 space-y-3 border-t border-ui-border-soft bg-surface-subtle p-4">
        <label className="flex items-start gap-2 text-sm text-content">
          <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} className={`mt-0.5 h-4 w-4 accent-brand ${FOCUS_RING}`} />
          Li e aceito os termos em nome da empresa.
        </label>
        <button type="button" onClick={onAccept} disabled={!accepted || busy} className={`flex w-full items-center justify-center gap-2 ${PRIMARY_BUTTON}`}>
          {busy && <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
          Habilitar assistente
        </button>
      </div>
    </div>
  );
}
