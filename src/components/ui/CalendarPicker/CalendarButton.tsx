'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import CalendarPicker, { type CalendarPickerProps } from '@/components/ui/CalendarPicker';

interface CalendarButtonProps extends Omit<CalendarPickerProps, 'onCancel'> {
  className: string;
  children: ReactNode;
  header?: ReactNode;
  title?: string;
  onOpen?: () => void;
}

/** O portal evita cortes em tabelas com rolagem e nos modais de filtro. */
export default function CalendarButton({ children, className, header, title, dateRange, onChange, onOpen }: CalendarButtonProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    const button = trigger.current;
    const popup = panel.current;
    if (!open || !button || !popup) return;
    const position = () => {
      const rect = button.getBoundingClientRect();
      const maxLeft = window.innerWidth - popup.offsetWidth - 8;
      const maxTop = window.innerHeight - popup.offsetHeight - 8;
      const above = rect.top - popup.offsetHeight - 8;
      const top = rect.bottom + 8 > maxTop && above >= 8 ? above : rect.bottom + 8;
      popup.style.left = Math.max(8, Math.min(rect.left, maxLeft)) + 'px';
      popup.style.top = Math.max(8, Math.min(top, maxTop)) + 'px';
    };
    const outside = (event: MouseEvent) => {
      if (!button.contains(event.target as Node) && !popup.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    };
    position();
    popup.focus({ preventScroll: true });
    const observer = new ResizeObserver(position);
    observer.observe(popup);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  return (
    <>
      <button type="button" ref={trigger} title={title} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => { if (!open) onOpen?.(); setOpen(!open); }} className={className}>
        {children}
      </button>
      {open && createPortal(
        <div ref={panel} role="dialog" aria-label="Selecionar período" tabIndex={-1} data-date-range-dropdown
          className="fixed z-[10000] max-h-[calc(100dvh-16px)] w-[510px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-ui-border-soft bg-surface p-3 text-content shadow-2xl outline-none sm:p-4">
          <div className="mb-3 flex items-center justify-between border-b border-ui-border-soft pb-2 text-sm font-medium">
            {header ?? 'Selecionar período'}
            <button type="button" aria-label="Fechar calendário" onClick={close} className="rounded p-1 text-content-muted hover:bg-surface-subtle">
              <X size={18} />
            </button>
          </div>
          <CalendarPicker dateRange={dateRange} onCancel={close} onChange={range => { onChange(range); close(); }} />
        </div>,
        document.body,
      )}
    </>
  );
}
