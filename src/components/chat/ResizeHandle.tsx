'use client';

/**
 * Borda esquerda do painel: arraste (ou use as setas) para mudar a largura;
 * clique duplo alterna entre a padrão e a larga.
 */
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { PANEL_WIDTH } from '@/hooks/useResizableWidth';
import { FOCUS_RING } from './styles';

const STEP = 40;

interface Props {
  width: number;
  onResize(next: number | ((shown: number) => number)): void;
  onToggle(): void;
}

export default function ResizeHandle({ width, onResize, onToggle }: Props) {
  /** Borda direita do painel no início do arraste: ela não se move. */
  const anchor = useRef<number | null>(null);

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    anchor.current = event.currentTarget.parentElement!.getBoundingClientRect().right;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (anchor.current !== null) onResize(anchor.current - event.clientX);
  };
  const stop = () => { anchor.current = null; };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowLeft: (shown: number) => shown + STEP,
      ArrowRight: (shown: number) => shown - STEP,
      Home: () => PANEL_WIDTH.default,
      End: () => PANEL_WIDTH.max,
    }[event.key];
    if (!next) return;
    event.preventDefault();
    onResize(next);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Largura do assistente"
      aria-valuenow={width}
      aria-valuemin={PANEL_WIDTH.default}
      aria-valuemax={PANEL_WIDTH.max}
      tabIndex={0}
      title="Arraste para ajustar a largura"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onDoubleClick={onToggle}
      onKeyDown={handleKeyDown}
      className={`group absolute inset-y-0 left-0 z-10 flex w-2.5 cursor-col-resize touch-none items-center justify-center ${FOCUS_RING}`}
    >
      <span aria-hidden="true" className="h-12 w-1 rounded-full bg-ui-border-soft transition-colors group-hover:bg-brand group-focus-visible:bg-brand" />
    </div>
  );
}
