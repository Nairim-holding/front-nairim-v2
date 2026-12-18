import type { OpenFinanceMovement, OpenFinancePeriod } from '@/core/entities/open-finance';

export const MATCH_DAYS = 7;
export const DAY_MS = 86_400_000;

export function canReconcile(movement: OpenFinanceMovement) {
  const cents = Math.round(Math.abs(movement.amount) * 100);
  return movement.currency === 'BRL' && cents > 0 && Number.isSafeInteger(cents)
    && cents / 100 === Math.abs(movement.amount);
}

export interface StatementRow extends OpenFinanceMovement {
  period: OpenFinancePeriod;
  linked: string | null;
  matches: { id: string; institutionId: string }[];
}

export interface MovementReference {
  period: OpenFinancePeriod;
  movementId: string;
  institutionId: string;
  amount: number;
  date: string;
}

export interface Option { id: string; name: string }
export interface Classification {
  category_id: string;
  subcategory_id: string | null;
  center_id: string | null;
  supplier_id: string | null;
}
export interface Catalog {
  categories: Option[];
  subcategories: (Option & { category_id: string })[];
  centers: Option[];
  suppliers: Option[];
}
export interface HistoryEntry extends Classification {
  description: string;
}

export interface Candidate {
  id: string;
  description: string;
  institutionId: string;
  date: string;
  amount: number;
  status: 'COMPLETED' | 'PENDING';
  version: string;
  transfer: boolean;
}

export interface ReconciliationData {
  linked: Map<string, string>;
  candidates: Candidate[];
}

export type Decision =
  | { kind: 'link'; transactionId: string; version: string }
  | { kind: 'create'; classification: Classification; description: string; eventDate: string; reviewedIds: string[] };

export type ViewAccess = (resource: string) => boolean;
