import type {
  CompleteCreditReconciliationInput,
  CompleteCreditReconciliationResult,
  CreditCandidate,
  CreditReconciliationSearchInput,
  CreditSearchOptions,
} from '@/core/entities/credit-reconciliation';

export interface LeaseCreditReconciliationRepository {
  search(companyId: string, input: CreditReconciliationSearchInput, options?: CreditSearchOptions): Promise<CreditCandidate[]>;
  complete(companyId: string, input: CompleteCreditReconciliationInput): Promise<CompleteCreditReconciliationResult>;
}
