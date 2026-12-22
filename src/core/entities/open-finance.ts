export type OpenFinanceProfile = 'PF' | 'PJ';

export interface OpenFinanceConnection {
  id: string;
  profile: OpenFinanceProfile;
  item_id: string | null;
  account_id: string | null;
}

export interface OpenFinanceItem {
  id: string;
  clientUserId: string | null;
  connector: { name: string; profile: OpenFinanceProfile | null };
  status: string | null;
  executionStatus: string | null;
  lastUpdatedAt: string | null;
  nextAutoSyncAt: string | null;
  consentExpiresAt: string | null;
}

/** A Pluggy recusa nova busca no banco antes de uma hora da última. */
export const OPEN_FINANCE_REFRESH_INTERVAL_MS = 60 * 60_000;

export type OpenFinanceRefresh = {
  status: 'updating' | 'updated' | 'recent' | 'failed' | 'reauthorize';
  lastUpdatedAt: string | null;
};

export interface OpenFinanceAccount {
  id: string;
  name: string;
  suffix: string | null;
}

export interface OpenFinanceConnectionView {
  profile: OpenFinanceProfile;
  bankName: string | null;
  account: OpenFinanceAccount | null;
  accounts: OpenFinanceAccount[];
  status: 'draft' | 'pending' | 'select-account' | 'connected' | 'reauthorize';
  nextAutoSyncAt: string | null;
}

export interface OpenFinanceMovement {
  id: string;
  date: string;
  description: string;
  amount: number;
  currency: string;
}

export interface OpenFinancePeriod {
  start: string;
  end: string;
  cursor?: string;
}

export interface OpenFinanceStatementPage {
  movements: OpenFinanceMovement[];
  nextCursor: string | null;
}
