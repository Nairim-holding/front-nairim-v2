/**
 * Situação de um contrato de locação calculada pela data de término — a mesma
 * regra usada nas telas de Locações e no assistente de IA.
 *
 * Camada: shared (função pura).
 */
import { occupancyDate } from './property-occupancy';

export type LeaseDateStatus = 'EXPIRED' | 'EXPIRING' | 'ACTIVE';

/** Último dia em que um contrato ainda conta como "vencendo" (um mês à frente). */
export function expiringLimit(today: Date): Date {
  const limit = new Date(today);
  limit.setUTCMonth(today.getUTCMonth() + 1);
  return limit;
}

/** CANCELED não é calculado aqui: quem chama nunca o sobrescreve. */
export function leaseStatusByDate(endDate: Date, today: Date = occupancyDate()): LeaseDateStatus {
  const end = new Date(endDate.toISOString().slice(0, 10) + 'T00:00:00.000Z');
  if (end < today) return 'EXPIRED';
  if (end <= expiringLimit(today)) return 'EXPIRING';
  return 'ACTIVE';
}
