import type {
  OpenFinanceAccount, OpenFinanceConnection, OpenFinanceItem,
  OpenFinancePeriod, OpenFinanceProfile, OpenFinanceSource, OpenFinanceStatementPage,
} from '@/core/entities/open-finance';

export interface OpenFinanceRepository {
  find(companyId: string): Promise<OpenFinanceConnection | null>;
  /** Modo escolhido pela empresa; `bank` quando ela nunca escolheu. */
  getSource(companyId: string): Promise<OpenFinanceSource>;
  setSource(companyId: string, source: OpenFinanceSource): Promise<void>;
  create(companyId: string, profile: OpenFinanceProfile): Promise<OpenFinanceConnection>;
  attachItem(connection: OpenFinanceConnection, itemId: string): Promise<boolean>;
  selectAccount(connection: OpenFinanceConnection, accountId: string): Promise<boolean>;
  /** Remove a conexão e solta os vínculos do extrato: uma nova conexão traz outros códigos de movimento. */
  remove(connection: OpenFinanceConnection): Promise<boolean>;
}

export interface OpenFinanceProvider {
  isConfigured(): boolean;
  getConnectorIds(profile: OpenFinanceProfile, source: OpenFinanceSource): Promise<number[]>;
  createConnectToken(connection: OpenFinanceConnection): Promise<string>;
  getItem(itemId: string): Promise<OpenFinanceItem | null>;
  /** Pede ao provedor uma nova busca no banco. O resultado chega depois, em `getItem`. */
  updateItem(itemId: string): Promise<void>;
  getAccounts(itemId: string): Promise<OpenFinanceAccount[]>;
  getMovements(accountId: string, period: OpenFinancePeriod, lastUpdatedAt: string | null): Promise<OpenFinanceStatementPage>;
  deleteItem(itemId: string): Promise<void>;
}
