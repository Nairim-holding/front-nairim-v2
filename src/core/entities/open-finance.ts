export type OpenFinanceProfile = 'PF' | 'PJ';

/**
 * Modo escolhido por empresa em Configurações.
 * `bank` (pago): conexão direta com o banco.
 * `meu-pluggy` (grátis): a conta é autorizada no Meu Pluggy, que atualiza o extrato sozinho uma vez por dia.
 */
export const OPEN_FINANCE_SOURCES = ['bank', 'meu-pluggy'] as const;
export type OpenFinanceSource = (typeof OPEN_FINANCE_SOURCES)[number];

export interface OpenFinanceSettings {
  enabled: boolean;
  source: OpenFinanceSource;
  /** Há conta autorizada: é preciso desconectar antes de trocar o modo. */
  connected: boolean;
}

export interface OpenFinanceConnection {
  id: string;
  profile: OpenFinanceProfile;
  item_id: string | null;
  account_id: string | null;
}

export interface OpenFinanceItem {
  id: string;
  clientUserId: string | null;
  connector: { name: string; source: OpenFinanceSource; profile: OpenFinanceProfile | null };
  status: string | null;
  executionStatus: string | null;
  lastUpdatedAt: string | null;
  nextAutoSyncAt: string | null;
  consentExpiresAt: string | null;
}

/** A Pluggy recusa nova busca no banco antes de uma hora da última. */
export const OPEN_FINANCE_REFRESH_INTERVAL_MS = 60 * 60_000;

export type OpenFinanceRefresh = {
  status: 'updating' | 'updated' | 'recent' | 'automatic' | 'failed' | 'reauthorize';
  lastUpdatedAt: string | null;
};

export interface OpenFinanceAccount {
  id: string;
  name: string;
  suffix: string | null;
}

export interface OpenFinanceConnectionView {
  profile: OpenFinanceProfile;
  source: OpenFinanceSource;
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
