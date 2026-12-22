import type {
  OpenFinanceAccount, OpenFinanceConnection, OpenFinanceItem,
  OpenFinancePeriod, OpenFinanceProfile, OpenFinanceStatementPage,
} from '@/core/entities/open-finance';

export interface OpenFinanceRepository {
  find(companyId: string): Promise<OpenFinanceConnection | null>;
  create(companyId: string, profile: OpenFinanceProfile): Promise<OpenFinanceConnection>;
  attachItem(connection: OpenFinanceConnection, itemId: string): Promise<boolean>;
  selectAccount(connection: OpenFinanceConnection, accountId: string): Promise<boolean>;
  remove(connection: OpenFinanceConnection): Promise<boolean>;
}

export interface OpenFinanceProvider {
  isConfigured(): boolean;
  getConnectorIds(profile: OpenFinanceProfile): Promise<number[]>;
  createConnectToken(connection: OpenFinanceConnection): Promise<string>;
  getItem(itemId: string): Promise<OpenFinanceItem | null>;
  /** Pede ao provedor uma nova busca no banco. O resultado chega depois, em `getItem`. */
  updateItem(itemId: string): Promise<void>;
  getAccounts(itemId: string): Promise<OpenFinanceAccount[]>;
  getMovements(accountId: string, period: OpenFinancePeriod, lastUpdatedAt: string | null): Promise<OpenFinanceStatementPage>;
  deleteItem(itemId: string): Promise<void>;
}
