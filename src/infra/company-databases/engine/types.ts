/** O pedaço de `pg.Client` que o motor usa. */
export interface SqlClient {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query(text: string, values?: unknown[]): Promise<{ rows: any[]; rowCount: number | null }>;
}

export interface Migration {
  name: string;
  sql: string;
  checksum: string;
}

/** Tudo o que define a estrutura do banco de uma empresa, lido do disco. */
export interface DatabaseStructure {
  baseline: string;
  /** Migrations já contidas em `baseline`. */
  included: string[];
  migrations: Migration[];
  /** Concessões de leitura do usuário do assistente de IA. */
  aiGrants: string;
}

export interface CompanyDatabaseRow {
  company_id: string;
  database_name: string;
  status: 'MIGRATING' | 'ACTIVE';
}

export interface MoveReport {
  databaseName: string;
  /** Linhas copiadas por tabela (só as que têm dados). */
  rows: Record<string, number>;
  total: number;
  warnings: string[];
  seconds: number;
}
