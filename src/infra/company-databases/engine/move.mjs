import { databaseUrl, quoteName, transaction, withClient } from './connection.mjs';
import { syncIdentity } from './identity.mjs';
import {
  copySelection, copyTable, deleteSelectedRows, findOrphans, fingerprint, identityReferences, keepRowsUsedByOthers,
  readCatalog, selectCompanyRows, syncSequences,
} from './rows.mjs';
import { createCompanyDatabase, dropCompanyDatabase } from './structure.mjs';

/**
 * Leva os dados de uma empresa do banco central para o banco próprio dela, e de
 * volta. Enquanto copia, a leitura continua e a escrita dessa empresa fica
 * travada (gatilho `nairim_guard_company_database`). Só vira para o outro banco
 * depois de conferir quantidade, conteúdo e chaves de todas as tabelas; em
 * qualquer falha a empresa continua exatamente onde estava.
 *
 * @typedef {import('./types').SqlClient} SqlClient
 * @typedef {import('./types').MoveReport} MoveReport
 * @typedef {import('./types').CompanyDatabaseRow} CompanyDatabaseRow
 * @typedef {import('./rows.mjs').Catalog} Catalog
 * @typedef {(message: string) => void} Log
 */

const FREEZE_WAIT_MS = 60_000;
const SNAPSHOT = 'BEGIN ISOLATION LEVEL REPEATABLE READ';

/** Falha esperada, com texto pronto para quem opera. */
export class CompanyDatabaseError extends Error {}

/** @param {SqlClient} client @param {string} companyId @returns {Promise<CompanyDatabaseRow | undefined>} */
async function findRegistered(client, companyId) {
  const { rows } = await client.query('SELECT company_id, database_name, status FROM "CompanyDatabase" WHERE company_id = $1', [companyId]);
  return rows[0];
}

/**
 * Uma operação por empresa de cada vez. A trava é da sessão: se o processo
 * morrer, o PostgreSQL a solta e a próxima execução desfaz o que ficou no meio.
 * @template T
 * @param {string} baseUrl @param {string} companyId
 * @param {(control: SqlClient) => Promise<T>} work
 */
async function withCompanyLock(baseUrl, companyId, work) {
  return withClient(baseUrl, async (control) => {
    const { rows: [{ locked }] } = await control.query(`SELECT pg_try_advisory_lock(hashtext('company-database'), hashtext($1)) AS locked`, [companyId]);
    if (!locked) throw new CompanyDatabaseError('Já existe uma operação de banco em andamento para esta empresa.');
    await undoInterrupted(control, baseUrl, companyId);
    return work(control);
  });
}

/** Com a trava na mão, qualquer cópia pela metade é de um processo que morreu.
 * @param {SqlClient} control @param {string} baseUrl @param {string} companyId */
async function undoInterrupted(control, baseUrl, companyId) {
  const registered = await findRegistered(control, companyId);
  if (registered?.status === 'MIGRATING') {
    await control.query(`DELETE FROM "CompanyDatabase" WHERE company_id = $1 AND status = 'MIGRATING'`, [companyId]);
    await dropCompanyDatabase(baseUrl, registered.database_name);
  } else if (registered) {
    await withClient(databaseUrl(baseUrl, registered.database_name), unlockWrites);
  }
}

/**
 * Desfaz uma cópia interrompida, se houver. Recusa se houver uma em andamento.
 * @param {string} baseUrl @param {string} companyId
 */
export async function recoverCompanyDatabase(baseUrl, companyId) {
  await withCompanyLock(baseUrl, companyId, async () => {});
}

/** Registrar a empresa num banco faz o gatilho dele recusar escrita nos dados dela.
 * @param {SqlClient} client @param {string} companyId @param {string} databaseName */
const lockWrites = (client, companyId, databaseName) => client.query(
  `INSERT INTO "CompanyDatabase" (company_id, database_name, status) VALUES ($1, $2, 'MIGRATING')`, [companyId, databaseName]);
/** No banco de uma empresa o registro só tem linha durante a volta para o central.
 * @param {SqlClient} own */
const unlockWrites = (own) => own.query('DELETE FROM "CompanyDatabase"');

/**
 * A trava de escrita só vale para transações que começaram depois dela. Espera
 * as anteriores terminarem para a cópia enxergar tudo o que elas gravaram.
 * @param {SqlClient} client
 */
async function waitForOlderTransactions(client) {
  const { rows: [{ cut }] } = await client.query('SELECT clock_timestamp()::text AS cut');
  for (const deadline = Date.now() + FREEZE_WAIT_MS; ;) {
    const { rows } = await client.query(`SELECT pid, application_name AS app, client_addr::text AS address FROM pg_stat_activity
      WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend' AND xact_start < $1::timestamptz`, [cut]);
    if (!rows.length) return;
    if (Date.now() > deadline) {
      throw new CompanyDatabaseError(`Há transação aberta há mais de ${FREEZE_WAIT_MS / 1000}s no banco: ${rows
        .map((row) => [`pid ${row.pid}`, row.app, row.address].filter(Boolean).join(' ')).join(', ')}. Encerre-a e tente de novo.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** @param {SqlClient} client */
async function assertCanCopy(client) {
  const { rows: [{ ok }] } = await client.query('SELECT rolsuper AS ok FROM pg_roles WHERE rolname = current_user');
  if (!ok) throw new CompanyDatabaseError('Mover dados entre bancos exige que o usuário de DATABASE_URL seja superusuário do PostgreSQL.');
}

/**
 * O central precisa ter tudo o que o banco da empresa tem. Devolve as colunas
 * que ele tem a mais (sobras de estruturas antigas), por tabela.
 * @param {Catalog} central @param {Catalog} own
 */
function legacyColumns(central, own) {
  const missing = [];
  /** @type {Map<string, string[]>} */
  const extra = new Map();
  for (const table of own.business) {
    const have = central.tables.get(table) ?? [];
    const want = own.tables.get(table) ?? [];
    missing.push(...want.filter((column) => !have.includes(column)).map((column) => `${table}.${column}`));
    const surplus = have.filter((column) => !want.includes(column));
    if (surplus.length) extra.set(table, surplus);
  }
  if (missing.length) {
    throw new CompanyDatabaseError(`O banco central está desatualizado. Aplique as migrations nele antes. Falta: ${missing.join(', ')}.`);
  }
  return extra;
}

/** @param {SqlClient} client @param {Map<string, string[]>} extra @returns {Promise<string[]>} */
async function legacyColumnsInUse(client, extra) {
  const used = [];
  for (const [table, columns] of extra) {
    for (const column of columns) {
      const { rows: [{ n }] } = await client.query(`SELECT count(t.${quoteName(column)})::int AS n FROM ${quoteName(table)} t
        JOIN company_rows c ON c.tbl = $1 AND c.id = t.id AND c.own`, [table]);
      if (n) used.push(`${table}.${column} (${n})`);
    }
  }
  return used;
}

/**
 * Copia as linhas marcadas em `source` e confere tudo antes de confirmar. Roda
 * dentro da transação de `target`, com os gatilhos e as chaves desligados.
 * @param {SqlClient} source @param {SqlClient} target
 * @param {Catalog} structure a do banco da empresa, que é a atual
 * @param {Log} log
 * @returns {Promise<Record<string, number>>} linhas por tabela
 */
async function copyAndVerify(source, target, structure, log) {
  await copySelection(source, target);
  const { rows: selected } = await source.query('SELECT tbl, count(*)::int AS n FROM company_rows GROUP BY tbl ORDER BY tbl');
  for (const { tbl, n } of selected) {
    await copyTable(source, target, tbl, structure);
    log(`${tbl}: ${n}`);
  }
  await syncSequences(target);

  const differences = [];
  for (const { tbl } of selected) {
    const [before, after] = await Promise.all([fingerprint(source, tbl, structure), fingerprint(target, tbl, structure)]);
    if (before.count !== after.count || before.hash !== after.hash) differences.push(`${tbl} (${before.count} → ${after.count})`);
  }
  if (differences.length) throw new CompanyDatabaseError(`A conferência encontrou diferença em ${differences.join(', ')}. Nada foi alterado.`);
  const orphans = await findOrphans(target, await readCatalog(target, structure));
  if (orphans.length) throw new CompanyDatabaseError(`A cópia deixaria registros sem vínculo: ${orphans.join('; ')}. Nada foi alterado.`);
  return Object.fromEntries(selected.map((row) => [row.tbl, row.n]));
}

/** @param {SqlClient} central @param {Catalog} own @param {Map<string, string[]>} extra @param {string} companyId */
async function collectWarnings(central, own, extra, companyId) {
  const { rows: foreign } = await central.query('SELECT tbl, count(*)::int AS n FROM company_rows WHERE NOT own GROUP BY tbl ORDER BY tbl');
  const warnings = foreign.map(({ tbl, n }) => `${n} registro(s) de ${tbl} pertencem a outra empresa, mas são citados por esta: foram copiados junto.`);
  for (const column of await legacyColumnsInUse(central, extra)) warnings.push(`Coluna antiga com dados, fora da estrutura atual: ${column}. Ficou só no banco central.`);
  const { tables } = await readCatalog(central);
  for (const [table, columns] of tables) {
    if (own.tables.has(table) || table === 'PublicSiteSettings' || !columns.includes('company_id')) continue;
    const { rows: [{ n }] } = await central.query(`SELECT count(*)::int AS n FROM ${quoteName(table)} WHERE company_id = $1`, [companyId]);
    if (n) warnings.push(`Tabela antiga com dados, fora da estrutura atual: ${table} (${n}). Ficou só no banco central.`);
  }
  return warnings;
}

/** @param {string} databaseName @param {Record<string, number>} rows @param {string[]} warnings @param {number} startedAt @returns {MoveReport} */
const report = (databaseName, rows, warnings, startedAt) => ({
  databaseName, rows, warnings,
  total: Object.values(rows).reduce((sum, n) => sum + n, 0),
  seconds: Math.round((Date.now() - startedAt) / 100) / 10,
});

/**
 * Banco central → banco próprio.
 * @param {{ baseUrl: string, companyId: string, structure: import('./types').DatabaseStructure, log?: Log }} options
 */
export async function moveToOwnDatabase({ baseUrl, companyId, structure, log = () => {} }) {
  return withCompanyLock(baseUrl, companyId, async (control) => {
    await assertCanCopy(control);
    const { rows: [company] } = await control.query('SELECT id, name, slug FROM "Company" WHERE id = $1', [companyId]);
    if (!company) throw new CompanyDatabaseError('Empresa não encontrada.');
    const registered = await findRegistered(control, companyId);
    if (registered) throw new CompanyDatabaseError(`${company.name} já usa o banco ${registered.database_name}.`);

    const databaseName = await createCompanyDatabase(baseUrl, company, structure);
    log(`Banco ${databaseName} criado.`);
    const startedAt = Date.now();
    let locked = false;
    try {
      await lockWrites(control, companyId, databaseName);
      locked = true;
      await waitForOlderTransactions(control);
      const { rows, warnings } = await withClient(databaseUrl(baseUrl, databaseName), (own) => withClient(baseUrl, (central) => transaction(central, async () => {
        const ownCatalog = await readCatalog(own);
        const centralCatalog = await readCatalog(central, ownCatalog);
        const extra = legacyColumns(centralCatalog, ownCatalog);
        await selectCompanyRows(central, centralCatalog, companyId, { references: true });
        await syncIdentity(central, own, companyId, {
          userIds: await identityReferences(central, centralCatalog, 'User'),
          companyIds: await identityReferences(central, centralCatalog, 'Company'),
        });
        const copied = await transaction(own, async () => {
          await own.query('SET LOCAL session_replication_role = replica');
          return copyAndVerify(central, own, ownCatalog, log);
        });
        await own.query('ANALYZE');
        return { rows: copied, warnings: await collectWarnings(central, ownCatalog, extra, companyId) };
      }, SNAPSHOT)));
      await control.query(`UPDATE "CompanyDatabase" SET status = 'ACTIVE', activated_at = now() AT TIME ZONE 'UTC' WHERE company_id = $1`, [companyId]);
      return report(databaseName, rows, warnings, startedAt);
    } catch (error) {
      // Linha fora de MIGRATING = a virada já aconteceu; o banco novo é o verdadeiro e não pode ser apagado.
      const undone = !locked || (await control.query(`DELETE FROM "CompanyDatabase" WHERE company_id = $1 AND status = 'MIGRATING'`, [companyId])).rowCount === 1;
      if (undone) await dropCompanyDatabase(baseUrl, databaseName);
      throw error;
    }
  });
}

/**
 * Banco próprio → banco central (caminho de volta). O banco da empresa não é
 * apagado: fica travado para escrita, como cópia de segurança.
 * @param {{ baseUrl: string, companyId: string, log?: Log }} options
 */
export async function returnToCentralDatabase({ baseUrl, companyId, log = () => {} }) {
  return withCompanyLock(baseUrl, companyId, async (control) => {
    await assertCanCopy(control);
    const registered = await findRegistered(control, companyId);
    if (!registered) throw new CompanyDatabaseError('Esta empresa já usa o banco central.');
    const databaseName = registered.database_name;
    const startedAt = Date.now();

    return withClient(databaseUrl(baseUrl, databaseName), async (own) => {
      await lockWrites(own, companyId, databaseName);
      try {
        await waitForOlderTransactions(own);
        const rows = await withClient(baseUrl, (central) => transaction(own, async () => {
          const ownCatalog = await readCatalog(own);
          await selectCompanyRows(own, ownCatalog, companyId, { references: true });
          return transaction(central, async () => {
            await central.query('SET LOCAL session_replication_role = replica');
            const centralCatalog = await readCatalog(central, ownCatalog);
            const extra = legacyColumns(centralCatalog, ownCatalog);
            // Sai a cópia que ficou para trás na ida; entra a versão atual.
            await selectCompanyRows(central, centralCatalog, companyId, { references: false });
            const legacy = await legacyColumnsInUse(central, extra);
            if (legacy.length) throw new CompanyDatabaseError(`O banco central guarda colunas antigas que a volta apagaria: ${legacy.join(', ')}.`);
            await deleteSelectedRows(central, centralCatalog);
            await central.query('DROP TABLE company_rows');
            const copied = await copyAndVerify(own, central, ownCatalog, log);
            await copyPendingAudit(own, central, ownCatalog);
            await central.query('SET LOCAL session_replication_role = origin');
            await central.query('DELETE FROM "CompanyDatabase" WHERE company_id = $1', [companyId]);
            return copied;
          });
        }, SNAPSHOT));
        return report(databaseName, rows, [], startedAt);
      } catch (error) {
        if (await findRegistered(control, companyId)) await unlockWrites(own);
        throw error;
      }
    });
  });
}

/** Auditoria ainda não entregue ao MongoDB: o entregador só visita bancos registrados.
 * @param {SqlClient} own @param {SqlClient} central @param {Catalog} structure */
async function copyPendingAudit(own, central, structure) {
  await own.query('DELETE FROM company_rows');
  await own.query(`INSERT INTO company_rows SELECT 'AuditLogOutbox', id, true FROM "AuditLogOutbox"`);
  await copyTable(own, central, 'AuditLogOutbox', structure);
}

/**
 * Apaga do banco central a cópia que ficou para trás depois da ida. Registros
 * que outra empresa ainda cita são mantidos.
 * @param {{ baseUrl: string, companyId: string }} options
 */
export async function purgeCentralCopy({ baseUrl, companyId }) {
  return withCompanyLock(baseUrl, companyId, async (control) => {
    await assertCanCopy(control);
    const registered = await findRegistered(control, companyId);
    if (!registered) throw new CompanyDatabaseError('Esta empresa usa o banco central: não há cópia antiga para apagar.');
    const ownCatalog = await withClient(databaseUrl(baseUrl, registered.database_name), (own) => readCatalog(own));
    return transaction(control, async () => {
      await control.query('SET LOCAL session_replication_role = replica');
      const catalog = await readCatalog(control, ownCatalog);
      await selectCompanyRows(control, catalog, companyId, { references: false });
      const kept = await keepRowsUsedByOthers(control, catalog);
      const deleted = await deleteSelectedRows(control, catalog);
      const orphans = await findOrphans(control, catalog);
      if (orphans.length) throw new CompanyDatabaseError(`A limpeza deixaria registros sem vínculo: ${orphans.join('; ')}. Nada foi apagado.`);
      return { deleted, kept };
    });
  });
}
