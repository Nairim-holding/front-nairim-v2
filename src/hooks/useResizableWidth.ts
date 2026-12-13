/**
 * Largura ajustável do painel do assistente no computador. A escolha fica no
 * navegador (`localStorage`); sem ele, vale só até recarregar a página.
 */
import { useCallback, useState } from 'react';

export const PANEL_WIDTH = { default: 400, wide: 720, max: 1200 };
const STORAGE_KEY = 'nairim.ai-chat.width';
/** Margens do painel dos dois lados (1,5rem cada). */
const GUTTER = 48;

/** Entre a largura padrão e o que cabe na janela. */
function clamp(width: number): number {
  const limit = Math.min(PANEL_WIDTH.max, window.innerWidth - GUTTER);
  return Math.round(Math.max(PANEL_WIDTH.default, Math.min(width, limit)));
}

function stored(): number {
  try {
    const value = Number(window.localStorage.getItem(STORAGE_KEY));
    return value >= PANEL_WIDTH.default && value <= PANEL_WIDTH.max ? value : PANEL_WIDTH.default;
  } catch {
    return PANEL_WIDTH.default;
  }
}

export function useResizableWidth() {
  const [width, setWidth] = useState(stored);

  /** Recebe a largura desejada ou uma conta sobre a que está na tela. */
  const resize = useCallback((next: number | ((shown: number) => number)) => {
    setWidth((current) => {
      const value = clamp(typeof next === 'function' ? next(clamp(current)) : next);
      try {
        window.localStorage.setItem(STORAGE_KEY, String(value));
      } catch { /* navegação privada sem armazenamento */ }
      return value;
    });
  }, []);

  const expanded = width > PANEL_WIDTH.default;
  const toggle = useCallback(() => resize(expanded ? PANEL_WIDTH.default : PANEL_WIDTH.wide), [expanded, resize]);

  return { width, expanded, resize, toggle };
}
