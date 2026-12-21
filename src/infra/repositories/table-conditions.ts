/** Listas do modal são opções exatas. Texto digitado mantém a busca parcial. */
export function textCondition(value: unknown) {
  return Array.isArray(value)
    ? { in: value.map(String), mode: 'insensitive' as const }
    : { contains: String(value), mode: 'insensitive' as const };
}

export function numericCondition(value: unknown) {
  if (Array.isArray(value)) return { in: value.map(Number).filter(Number.isFinite) };
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}
