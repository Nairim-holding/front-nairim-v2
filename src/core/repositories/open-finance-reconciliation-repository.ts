import type { OpenFinanceMovement } from '@/core/entities/open-finance';
import type {
  Candidate, Catalog, HistoryEntry, LeaseGroupMatch, Option, ReconciliationData, ViewAccess,
} from '@/core/entities/open-finance-reconciliation';

export interface ReconciliationRepository {
  institutions(companyId: string): Promise<Option[]>;
  find(companyId: string, movements: OpenFinanceMovement[], institutionId?: string): Promise<ReconciliationData>;
  catalog(companyId: string, movement: OpenFinanceMovement, access: ViewAccess): Promise<Catalog>;
  history(companyId: string, institutionId: string, movement: OpenFinanceMovement): Promise<HistoryEntry[]>;
  link(companyId: string, movement: OpenFinanceMovement, candidate: Candidate): Promise<void>;
  /** Repasses de locação cujo crédito cai na data, de todas as contas ou de uma. */
  leaseGroups(companyId: string, date: string, institutionId?: string): Promise<LeaseGroupMatch[]>;
  /** Conclui os pendentes do repasse e vincula o movimento ao aluguel, numa transação. */
  linkLease(companyId: string, movement: OpenFinanceMovement, group: LeaseGroupMatch): Promise<void>;
  /** Marca ("Ignorar") ou desmarca o movimento; repetir a mesma marcação não muda nada. */
  setIgnored(companyId: string, movementId: string, ignored: boolean): Promise<void>;
}
