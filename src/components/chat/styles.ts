/** Classes compartilhadas do assistente (só tokens do tema). */
export const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand';

export const ICON_BUTTON = `flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-content-muted transition-colors hover:bg-surface-subtle hover:text-content disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

export const SECONDARY_BUTTON = `rounded-xl border border-ui-border-soft bg-surface px-3 py-2 text-sm text-content transition-colors hover:bg-surface-subtle ${FOCUS_RING}`;

export const PRIMARY_BUTTON = `rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-offset-2 ${FOCUS_RING}`;
