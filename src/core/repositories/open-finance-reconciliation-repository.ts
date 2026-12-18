import type { OpenFinanceMovement } from '@/core/entities/open-finance';
import type { Candidate, Catalog, HistoryEntry, Option, ReconciliationData, ViewAccess } from '@/core/entities/open-finance-reconciliation';

export interface ReconciliationRepository {
  institutions(companyId: string): Promise<Option[]>;
  find(companyId: string, movements: OpenFinanceMovement[], institutionId?: string): Promise<ReconciliationData>;
  catalog(companyId: string, movement: OpenFinanceMovement, access: ViewAccess): Promise<Catalog>;
  history(companyId: string, institutionId: string, movement: OpenFinanceMovement): Promise<HistoryEntry[]>;
  link(companyId: string, movement: OpenFinanceMovement, candidate: Candidate): Promise<void>;
}
