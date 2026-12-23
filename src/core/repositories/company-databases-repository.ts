/** Resultado da mudança de uma empresa para o banco próprio. */
export interface CompanyDatabaseMove {
  database_name: string;
  /** Registros copiados e conferidos. */
  records: number;
  /** Observações para quem administra (ex.: registro citado por duas empresas). */
  warnings: string[];
}

/**
 * Contrato do banco de dados próprio de cada empresa.
 *
 * Implementação: infra/company-databases/company-databases.ts.
 * Regras: docs/plataforma/bancos-por-empresa/_index.md.
 *
 * Camada: core.
 */
export interface CompanyDatabasesRepository {
  /**
   * Cria, vazio e pronto para uso, o banco de uma empresa que vai ser cadastrada.
   * `null` = esta instalação não usa bancos por empresa; os dados ficam no central.
   */
  create(company: { id: string; slug: string }): Promise<string | null>;
  /** Apaga um banco recém-criado cuja empresa não chegou a ser cadastrada. Nunca lança. */
  discard(databaseName: string): Promise<void>;
  /** `false` = os dados da empresa estão no banco central. */
  hasOwn(companyId: string): Promise<boolean>;
  /** Leva para um banco próprio os dados de uma empresa que está no central. */
  move(companyId: string): Promise<CompanyDatabaseMove>;
}
