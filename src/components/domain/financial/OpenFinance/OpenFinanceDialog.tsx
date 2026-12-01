'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export const openFinanceButtonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm font-medium text-content hover:bg-surface-subtle disabled:opacity-50';
export const openFinanceInputClass = 'rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm text-content';

export default function OpenFinanceDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl overflow-auto rounded-xl border border-ui-border bg-surface p-5 text-content shadow-xl backdrop:bg-black/50 sm:p-6"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <div className="mb-5 flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold" id={titleId}>{title}</h2>
        <button type="button" aria-label="Fechar" onClick={onClose} className="rounded p-1 text-content-muted hover:text-content">
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
