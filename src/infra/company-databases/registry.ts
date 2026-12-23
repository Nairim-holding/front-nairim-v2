import { getReportingCompanyIds, runWithReportingCompanies } from '@/infra/database/reporting-context';

/**
 * Onde estão os dados de cada empresa, segundo a tabela `CompanyDatabase` do
 * banco central. Sem linha ativa = banco central.
 *
 * O registro inteiro fica em memória por poucos segundos. Um processo com a
 * cópia vencida não perde dado: o gatilho `nairim_guard_company_database`
 * recusa a escrita no banco errado e o roteador relê o registro.
 */
export interface RegisteredDatabase {
  company_id: string;
  database_name: string;
  status: string;
}
type Loader = () => Promise<RegisteredDatabase[]>;

const TTL_MS = 5_000;

interface RegistryState {
  loader?: Loader;
  active: Map<string, string>;
  expiresAt: number;
  version: number;
  loading?: Promise<void>;
}
const globalForRegistry = globalThis as unknown as { companyDatabaseRegistry?: RegistryState };
const state: RegistryState = globalForRegistry.companyDatabaseRegistry ??= { active: new Map(), expiresAt: 0, version: 0 };

export function configureRegistry(loader: Loader): void {
  state.loader = loader;
}

/** Chamado depois de criar ou mover um banco neste processo. */
export function invalidateRegistry(): void {
  state.version += 1;
  state.expiresAt = 0;
}

/** A migration do registro ainda não chegou neste banco: tudo segue no central. */
const isMissingTable = (error: unknown) => (error as { code?: string } | null)?.code === 'P2021';

async function load(loader: Loader): Promise<void> {
  for (;;) {
    const version = state.version;
    let rows: RegisteredDatabase[] = [];
    try {
      rows = await loader();
    } catch (error) {
      if (!isMissingTable(error)) throw error;
    }
    // Invalidado durante a leitura: o que chegou pode ser anterior à mudança.
    if (version !== state.version) continue;
    state.active = new Map(rows.filter((row) => row.status === 'ACTIVE').map((row) => [row.company_id, row.database_name]));
    state.expiresAt = Date.now() + TTL_MS;
    return;
  }
}

async function readActive(): Promise<Map<string, string>> {
  if (state.loader && Date.now() >= state.expiresAt) {
    state.loading ??= load(state.loader).finally(() => { state.loading = undefined; });
    await state.loading;
  }
  return state.active;
}

/** Nome do banco próprio da empresa, ou `null` quando os dados estão no central. */
export async function locateCompanyDatabase(companyId: string): Promise<string | null> {
  return (await readActive()).get(companyId) ?? null;
}

/** Alguma empresa já saiu do banco central? */
export async function hasCompanyDatabases(): Promise<boolean> {
  return (await readActive()).size > 0;
}

export interface DatabaseGroup {
  /** `null` = banco central. */
  database: string | null;
  companyIds: string[];
}

export async function groupByDatabase(companyIds: readonly string[]): Promise<DatabaseGroup[]> {
  const groups = new Map<string | null, string[]>();
  for (const id of companyIds) {
    const database = await locateCompanyDatabase(id);
    groups.set(database, [...(groups.get(database) ?? []), id]);
  }
  return [...groups].map(([database, ids]) => ({ database, companyIds: ids }));
}

/**
 * Para SQL direto em relatório consolidado: roda `query` uma vez por banco, com
 * o escopo reduzido às empresas daquele banco, e devolve as linhas juntas. O
 * filtro por empresa precisa ser montado DENTRO de `query`.
 */
export async function forEachReportingDatabase<T>(query: () => Promise<T[]>): Promise<T[]> {
  const ids = getReportingCompanyIds();
  const groups = ids ? await groupByDatabase(ids) : [];
  if (groups.length <= 1) return query();
  const parts = await Promise.all(groups.map((group) => runWithReportingCompanies(group.companyIds, query)));
  return parts.flat();
}
