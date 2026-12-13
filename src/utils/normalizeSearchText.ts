/** Texto para comparação em buscas: sem acento, sem diferenciar maiúsculas. */
export const normalizeSearchText = (text: unknown): string =>
  String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
