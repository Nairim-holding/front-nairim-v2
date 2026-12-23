import type { ExtendedPrisma } from '@/infra/database/prisma';
import { CENTRAL_MODELS, isCentralDatabaseForced } from '@/infra/database/central-context';
import { getReportingCompanyIds, isReportingModel, runWithReportingCompanies } from '@/infra/database/reporting-context';
import { getCurrentCompanyId } from '@/infra/database/tenant-context';
import { UnavailableError } from '@/core/errors/domain-errors';
import type { CompanyClients } from './clients';
import { planConsolidatedRead } from './merge-reads';
import { groupByDatabase, hasCompanyDatabases, invalidateRegistry, locateCompanyDatabase } from './registry';

/**
 * O `prisma` que todo o sistema importa: escolhe o banco de cada operação.
 *
 * - Identidade (empresas, usuários, grupos, permissões) → sempre banco central.
 * - Demais models, `$transaction` e SQL direto → banco da empresa do contexto
 *   (`runWithTenant`), que pode ser o próprio central.
 * - Leitura consolidada (`runWithReportingCompanies`) → cada banco envolvido,
 *   com o resultado juntado em memória.
 *
 * Nenhum repositório precisa saber disso. O contrato completo e as exceções
 * estão em docs/plataforma/bancos-por-empresa/_index.md.
 */

const modelName = (delegate: string) => delegate[0].toUpperCase() + delegate.slice(1);
const isCentral = (delegate: string) => CENTRAL_MODELS.has(modelName(delegate));
/** Mudou um destes = as cópias mínimas nos bancos das empresas podem estar velhas. */
const MIRRORED_DELEGATES = new Set(['company', 'user']);
const READS = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'findUnique', 'findUniqueOrThrow', 'count', 'aggregate', 'groupBy']);
const RAW = new Set(['$queryRaw', '$queryRawUnsafe', '$executeRaw', '$executeRawUnsafe']);

export interface RoutedPrismaOptions {
  central: ExtendedPrisma;
  clients: CompanyClients;
  /** Antes de gravar no banco de uma empresa: garante as cópias de empresa e usuário. */
  beforeWrite?: (companyId: string, databaseName: string) => Promise<void>;
  /** Depois de gravar empresa ou usuário no banco central. */
  onIdentityChange?: () => void;
  /** O banco recusou uma escrita porque os dados mudaram de lugar. */
  onMisplacedWrite?: (companyId: string) => void;
}

// O Prisma expõe os delegates dinamicamente; o tipo público volta na saída.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dynamic = Record<string, any>;

/**
 * A operação começa já, como em qualquer função `async` (o Prisma só começaria
 * no `await`, talvez fora do contexto da empresa). Quem chamou recebe o erro no
 * próprio `await`; o `catch` vazio só evita o aviso de rejeição sem dono quando
 * outra promessa do mesmo grupo falha antes.
 */
function start<T>(work: () => Promise<T>): Promise<T> {
  const promise = work();
  promise.catch(() => {});
  return promise;
}

const warned = new Set<string>();
/**
 * Sem empresa no contexto, a operação só enxerga o banco central, onde os dados
 * de quem já mudou ficaram parados. Avisa uma vez por consulta, para um ponto
 * esquecido do sistema aparecer no log em vez de mostrar dado velho em silêncio.
 */
async function warnWithoutCompany(operation: string): Promise<void> {
  if (warned.has(operation) || !(await hasCompanyDatabases())) return;
  warned.add(operation);
  console.warn(`[company-database] ${operation} sem empresa no contexto: usou só o banco central. Falta runWithTenant?`);
}

const errorText = (error: unknown): string => error instanceof Error ? `${error.message} ${errorText(error.cause)}` : '';

export function createRoutedPrisma(options: RoutedPrismaOptions): ExtendedPrisma {
  const { clients, beforeWrite, onIdentityChange, onMisplacedWrite } = options;
  const central = options.central as unknown as Dynamic;

  async function onDatabase<T>(database: string | null, work: (client: Dynamic) => Promise<T>): Promise<T> {
    try {
      return await (database ? clients.use(database, (client) => work(client as unknown as Dynamic)) : work(central));
    } catch (error) {
      if (!errorText(error).includes('NAIRIM_COMPANY_DATABASE')) throw error;
      const companyId = getCurrentCompanyId();
      invalidateRegistry();
      if (companyId) onMisplacedWrite?.(companyId);
      throw new UnavailableError('Os dados desta empresa estão sendo movidos para outro banco de dados. Aguarde um instante e tente de novo.');
    }
  }

  /** Executa no banco dono dos dados do contexto atual. */
  async function onCurrentDatabase<T>(writes: boolean, work: (client: Dynamic, own: boolean) => Promise<T>): Promise<T> {
    const companyId = isCentralDatabaseForced() ? undefined : getCurrentCompanyId();
    const database = companyId ? await locateCompanyDatabase(companyId) : null;
    if (companyId && database && writes) await beforeWrite?.(companyId, database);
    return onDatabase(database, (client) => work(client, database !== null));
  }

  async function readConsolidated(delegate: string, operation: string, args: unknown, companyIds: readonly string[]) {
    const groups = await groupByDatabase(companyIds);
    if (groups.length === 1) return onDatabase(groups[0].database, async (client) => client[delegate][operation](args));
    const plan = planConsolidatedRead(modelName(delegate), operation, args as Dynamic);
    // O escopo de cada banco são só as empresas que moram nele: o central guarda cópias antigas das que já mudaram.
    return plan.merge(await Promise.all(groups.map((group) => runWithReportingCompanies(group.companyIds, () =>
      onDatabase(group.database, async (client) => client[delegate][operation](plan.args))))));
  }

  async function runRaw(method: string, args: unknown[]) {
    const reporting = isCentralDatabaseForced() ? undefined : getReportingCompanyIds();
    if (!reporting) return onCurrentDatabase(method.startsWith('$execute'), async (client) => client[method](...args));
    const groups = await groupByDatabase(reporting);
    if (groups.length !== 1) throw new Error('SQL direto em relatório consolidado precisa de forEachReportingDatabase (company-databases/registry.ts).');
    return onDatabase(groups[0].database, async (client) => client[method](...args));
  }

  const identityDelegate = (delegate: string) => operations(delegate, (operation, args) => start(async () => {
    const result = await central[delegate][operation](args);
    if (!READS.has(operation) && MIRRORED_DELEGATES.has(delegate)) onIdentityChange?.();
    return result;
  }));

  const businessDelegate = (delegate: string) => operations(delegate, (operation, args) => start(async () => {
    const reads = READS.has(operation);
    const reporting = reads && !isCentralDatabaseForced() && isReportingModel(modelName(delegate)) ? getReportingCompanyIds() : undefined;
    if (reporting) return readConsolidated(delegate, operation, args, reporting);
    if (!getCurrentCompanyId() && !isCentralDatabaseForced() && delegate !== 'auditLogOutbox') await warnWithoutCompany(`${delegate}.${operation}`);
    return onCurrentDatabase(!reads, async (client) => client[delegate][operation](args));
  }));

  /**
   * Dentro da transação de uma empresa a identidade continua no central: ler vai
   * para lá (fora da transação); gravar não teria como ser desfeito junto, então
   * é erro de programação.
   */
  const identityInsideCompany = (delegate: string) => operations(delegate, (operation, args) => {
    if (!READS.has(operation)) throw new Error(`"${delegate}.${operation}" dentro de uma transação da empresa: use runOnCentralDatabase.`);
    return start(async () => central[delegate][operation](args));
  });

  function operations(delegate: string, run: (operation: string, args: unknown) => Promise<unknown>) {
    return new Proxy({}, {
      get: (_target, operation) => typeof operation === 'string' && typeof central[delegate][operation] === 'function'
        ? (args: unknown) => run(operation, args) : central[delegate][operation],
    });
  }

  const withCentralIdentity = (tx: Dynamic) => new Proxy(tx, {
    get(target, key) {
      if (typeof key === 'string' && target[key] && isCentral(key)) return identityInsideCompany(key);
      const value = target[key as string];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  const transaction = (callback: (tx: Dynamic) => Promise<unknown>, transactionOptions?: unknown) => start(async () => {
    const result = await onCurrentDatabase(true, async (client, own) =>
      client.$transaction(own ? (tx: Dynamic) => callback(withCentralIdentity(tx)) : callback, transactionOptions));
    if (isCentralDatabaseForced()) onIdentityChange?.();
    return result;
  });

  const delegates = new Map<string, unknown>();
  return new Proxy(central, {
    get(target, key) {
      if (typeof key !== 'string') return target[key as unknown as string];
      if (key === '$transaction') return transaction;
      if (key === '$disconnect') return async () => { await Promise.all([target.$disconnect(), clients.closeAll()]); };
      if (RAW.has(key)) return (...args: unknown[]) => start(() => runRaw(key, args));
      if (key.startsWith('$') || typeof target[key]?.findMany !== 'function') return target[key];
      if (!delegates.has(key)) delegates.set(key, isCentral(key) ? identityDelegate(key) : businessDelegate(key));
      return delegates.get(key);
    },
  }) as unknown as ExtendedPrisma;
}
