import { quoteName, quoteText } from './connection.mjs';
import { IDENTITY_TABLES } from './structure.mjs';

/** Tabelas que nunca viajam entre o banco central e o da empresa. */
const OUTSIDE = new Set([...IDENTITY_TABLES, 'CompanyDatabase', 'AuditLogOutbox', '_prisma_migrations']);
const BATCH = 500;
const SELECTION_TABLE = `CREATE TEMP TABLE company_rows (tbl text NOT NULL, id text NOT NULL, own boolean NOT NULL,
  PRIMARY KEY (tbl, id)) ON COMMIT DROP`;

/**
 * Tabelas sem `company_id`: a empresa vem do registro pai. A ordem importa
 * (ContactChannel depende de Contact). `Address` não tem pai: é alcançado pelas
 * tabelas de ligação. O teste do motor falha se uma tabela nova ficar de fora.
 * @type {Record<string, [string, string][]>}
 */
export const PARENTS = {
  PropertyValue: [['property_id', 'Property']],
  PropertyIptu: [['property_id', 'Property']],
  PropertyAddress: [['property_id', 'Property']],
  OwnerAddress: [['owner_id', 'Owner']],
  TenantAddress: [['tenant_id', 'Tenant']],
  AgencyAddress: [['agency_id', 'Agency']],
  SupplierAddress: [['supplier_id', 'Supplier']],
  PlanningMonth: [['planning_id', 'Planning']],
  InvestmentTransaction: [['investment_id', 'Investment']],
  InvestmentMonthBalance: [['investment_id', 'Investment']],
  AdjustmentIndexValue: [['adjustment_index_id', 'AdjustmentIndex']],
  Contact: [['owner_id', 'Owner'], ['tenant_id', 'Tenant'], ['agency_id', 'Agency'], ['supplier_id', 'Supplier']],
  ContactChannel: [['contact_id', 'Contact']],
};
const ADDRESS_LINKS = ['PropertyAddress', 'OwnerAddress', 'TenantAddress', 'AgencyAddress', 'SupplierAddress'];

/**
 * @typedef {{ from: string, fromColumns: string[], to: string, toColumns: string[] }} ForeignKey
 * @typedef {{ tables: Map<string, string[]>, json: Map<string, string[]>, business: string[], foreignKeys: ForeignKey[] }} Catalog
 *   `tables`: colunas por tabela; `json`: quais delas são JSON; `business`: tabelas que viajam.
 * @typedef {import('./types').SqlClient} SqlClient
 */

/**
 * @param {SqlClient} client
 * @param {Catalog} [structure] limita às tabelas desta estrutura (o central pode ter tabelas antigas)
 * @returns {Promise<Catalog>}
 */
export async function readCatalog(client, structure) {
  const { rows } = await client.query(`SELECT c.relname AS name, array_agg(a.attname::text ORDER BY a.attnum) AS columns,
      coalesce(array_agg(a.attname::text) FILTER (WHERE a.atttypid IN ('json'::regtype, 'jsonb'::regtype)), '{}') AS json
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace GROUP BY c.relname ORDER BY c.relname`);
  const { rows: keys } = await client.query(`SELECT src.relname AS from, dst.relname AS to,
      (SELECT array_agg(a.attname::text ORDER BY k.n) FROM unnest(f.conkey) WITH ORDINALITY k(att, n)
        JOIN pg_attribute a ON a.attrelid = f.conrelid AND a.attnum = k.att) AS "fromColumns",
      (SELECT array_agg(a.attname::text ORDER BY k.n) FROM unnest(f.confkey) WITH ORDINALITY k(att, n)
        JOIN pg_attribute a ON a.attrelid = f.confrelid AND a.attnum = k.att) AS "toColumns"
    FROM pg_constraint f JOIN pg_class src ON src.oid = f.conrelid JOIN pg_class dst ON dst.oid = f.confrelid
    WHERE f.contype = 'f' AND src.relnamespace = 'public'::regnamespace ORDER BY src.relname, f.conname`);
  const known = (/** @type {string} */ name) => !structure || structure.tables.has(name);
  const tables = new Map(rows.map((row) => [row.name, row.columns]));
  return {
    tables,
    json: new Map(rows.map((row) => [row.name, row.json])),
    business: [...tables.keys()].filter((name) => !OUTSIDE.has(name) && known(name)),
    foreignKeys: keys.filter((fk) => known(fk.from) && known(fk.to)),
  };
}

/** @param {ForeignKey} fk @param {string} child @param {string} parent */
const joinOn = (fk, child, parent) => fk.fromColumns
  .map((column, i) => `${parent}.${quoteName(fk.toColumns[i])} = ${child}.${quoteName(column)}`).join(' AND ');

/** Tabelas de negócio que o motor não sabe a que empresa pertencem.
 * @param {Catalog} catalog */
export const tablesWithoutOwner = (catalog) => catalog.business
  .filter((name) => !catalog.tables.get(name)?.includes('company_id') && !PARENTS[name] && name !== 'Address');

/**
 * Marca em `company_rows` (tabela temporária, some no fim da transação) tudo o
 * que é da empresa. Com `references`, marca também — como `own = false` — os
 * registros de outra empresa citados por ela, senão as chaves ficariam órfãs.
 * @param {SqlClient} client @param {Catalog} catalog @param {string} companyId
 * @param {{ references: boolean }} options
 */
export async function selectCompanyRows(client, catalog, companyId, { references }) {
  const unknown = tablesWithoutOwner(catalog);
  if (unknown.length) throw new Error(`Tabelas sem empresa definida em rows.mjs: ${unknown.join(', ')}`);

  await client.query(SELECTION_TABLE);
  for (const table of catalog.business) {
    if (!catalog.tables.get(table)?.includes('company_id')) continue;
    await client.query(`INSERT INTO company_rows SELECT ${quoteText(table)}, id, true FROM ${quoteName(table)} WHERE company_id = $1`, [companyId]);
  }
  for (const [table, parents] of Object.entries(PARENTS)) {
    if (!catalog.tables.has(table)) continue;
    for (const [column, parent] of parents) {
      await client.query(`INSERT INTO company_rows SELECT ${quoteText(table)}, t.id, true FROM ${quoteName(table)} t
        JOIN company_rows p ON p.tbl = ${quoteText(parent)} AND p.id = t.${quoteName(column)} ON CONFLICT DO NOTHING`);
    }
  }
  for (const link of ADDRESS_LINKS) {
    await client.query(`INSERT INTO company_rows SELECT DISTINCT 'Address', l.address_id, true FROM ${quoteName(link)} l
      JOIN company_rows c ON c.tbl = ${quoteText(link)} AND c.id = l.id ON CONFLICT DO NOTHING`);
  }
  await client.query('ANALYZE company_rows');
  if (!references) return;

  const keys = catalog.foreignKeys.filter((fk) => !OUTSIDE.has(fk.from) && !OUTSIDE.has(fk.to));
  for (let added = 1; added;) {
    added = 0;
    for (const fk of keys) {
      const { rowCount } = await client.query(`INSERT INTO company_rows SELECT DISTINCT ${quoteText(fk.to)}, d.id, false
        FROM ${quoteName(fk.from)} s JOIN company_rows c ON c.tbl = ${quoteText(fk.from)} AND c.id = s.id
        JOIN ${quoteName(fk.to)} d ON ${joinOn(fk, 's', 'd')} ON CONFLICT DO NOTHING`);
      added += rowCount ?? 0;
    }
  }
}

/** Usuários e empresas citados pelas linhas marcadas.
 * @param {SqlClient} client @param {Catalog} catalog @param {'User' | 'Company'} table @returns {Promise<string[]>} */
export async function identityReferences(client, catalog, table) {
  const selects = catalog.foreignKeys.filter((fk) => fk.to === table && !OUTSIDE.has(fk.from)).map((fk) => `
    SELECT s.${quoteName(fk.fromColumns[0])} AS id FROM ${quoteName(fk.from)} s
    JOIN company_rows c ON c.tbl = ${quoteText(fk.from)} AND c.id = s.id WHERE s.${quoteName(fk.fromColumns[0])} IS NOT NULL`);
  const { rows } = await client.query(selects.join(' UNION '));
  return rows.map((row) => row.id);
}

/** Lê uma consulta em lotes de texto JSON, sem trazer tudo para a memória.
 * @param {SqlClient} client @param {string} select @param {(json: string) => Promise<unknown>} write */
async function inBatches(client, select, write) {
  await client.query(`DECLARE company_copy NO SCROLL CURSOR FOR SELECT row_to_json(r)::text AS row FROM (${select}) r`);
  for (;;) {
    const { rows } = await client.query(`FETCH ${BATCH} FROM company_copy`);
    if (!rows.length) break;
    await write(`[${rows.map((row) => row.row).join(',')}]`);
  }
  await client.query('CLOSE company_copy');
}

/** Leva a marcação para o destino: a conferência compara as mesmas linhas dos dois lados.
 * @param {SqlClient} source @param {SqlClient} target */
export async function copySelection(source, target) {
  await target.query(SELECTION_TABLE);
  await inBatches(source, 'SELECT * FROM company_rows', (json) => target.query(
    'INSERT INTO company_rows SELECT * FROM json_populate_recordset(NULL::company_rows, $1::json)', [json]));
  await target.query('ANALYZE company_rows');
}

/**
 * Copia as linhas marcadas de uma tabela. Elas viajam como texto JSON gerado e
 * lido pelo próprio PostgreSQL: decimais e datas não passam pelo JavaScript.
 * Vão na ordem física em que estão: consulta sem `ORDER BY` continua mostrando a
 * mesma sequência de antes. Linha que já existe no destino é mantida; a
 * conferência acusa se for diferente.
 * @param {SqlClient} source @param {SqlClient} target @param {string} table @param {Catalog} structure
 */
export async function copyTable(source, target, table, structure) {
  const columns = structure.tables.get(table) ?? [];
  const json = new Set(structure.json.get(table));
  // Coluna JSON vai como texto: dentro do JSON da linha, `null` de JSON e campo vazio seriam iguais.
  const read = columns.map((column) => `t.${quoteName(column)}${json.has(column) ? `::text AS ${quoteName(column)}` : ''}`).join(', ');
  const write = columns.map((column) => json.has(column) ? `(${quoteName(column)} #>> '{}')::jsonb` : quoteName(column)).join(', ');
  await inBatches(source, `SELECT ${read} FROM ${quoteName(table)} t JOIN company_rows c ON c.tbl = ${quoteText(table)} AND c.id = t.id ORDER BY t.ctid`, (rows) => target.query(
    `INSERT INTO ${quoteName(table)} (${columns.map(quoteName).join(', ')}) SELECT ${write}
     FROM json_populate_recordset(NULL::${quoteName(table)}, $1::json) ON CONFLICT DO NOTHING`, [rows]));
}

/**
 * Quantidade e resumo do conteúdo das linhas próprias marcadas, comparáveis entre bancos.
 * @param {SqlClient} client @param {string} table @param {Catalog} structure
 * @returns {Promise<{ count: number, hash: string | null }>}
 */
export async function fingerprint(client, table, structure) {
  const columns = [...(structure.tables.get(table) ?? [])].sort().map((column) => `t.${quoteName(column)}`).join(', ');
  const { rows: [row] } = await client.query(`SELECT count(*)::int AS count,
      md5(string_agg(md5(ROW(${columns})::text), '' ORDER BY t.id COLLATE "C")) AS hash
    FROM ${quoteName(table)} t JOIN company_rows c ON c.tbl = $1 AND c.id = t.id AND c.own`, [table]);
  return row;
}

/** Chaves estrangeiras apontando para o nada. A cópia desliga a checagem do banco; esta a refaz.
 * @param {SqlClient} client @param {Catalog} catalog @returns {Promise<string[]>} */
export async function findOrphans(client, catalog) {
  const orphans = [];
  for (const fk of catalog.foreignKeys) {
    const filled = fk.fromColumns.map((column) => `s.${quoteName(column)} IS NOT NULL`).join(' AND ');
    const { rows: [{ n }] } = await client.query(`SELECT count(*)::int AS n FROM ${quoteName(fk.from)} s
      WHERE ${filled} AND NOT EXISTS (SELECT 1 FROM ${quoteName(fk.to)} d WHERE ${joinOn(fk, 's', 'd')})`);
    if (n) orphans.push(`${fk.from}.${fk.fromColumns.join('+')} → ${fk.to}: ${n}`);
  }
  return orphans;
}

/** Numeradores continuam de onde os dados pararam, sem nunca voltar.
 * @param {SqlClient} client */
export async function syncSequences(client) {
  for (const [sequence, table, column] of [
    ['public."Supplier_sequential_id_seq"', 'Supplier', 'sequential_id'],
    ['public.transaction_statement_order_seq', 'Transaction', 'statement_order'],
  ]) {
    await client.query(`SELECT setval('${sequence}', greatest(used.top, seq.last_value))
      FROM (SELECT max(${quoteName(column)})::bigint AS top FROM ${quoteName(table)}) used, ${sequence} seq WHERE used.top IS NOT NULL`);
  }
}

/** Apaga as linhas marcadas. Exige os gatilhos desligados na transação.
 * @param {SqlClient} client @param {Catalog} catalog */
export async function deleteSelectedRows(client, catalog) {
  /** @type {Record<string, number>} */
  const deleted = {};
  for (const table of catalog.business) {
    const { rowCount } = await client.query(`DELETE FROM ${quoteName(table)} t USING company_rows c WHERE c.tbl = ${quoteText(table)} AND c.id = t.id`);
    if (rowCount) deleted[table] = rowCount;
  }
  return deleted;
}

/** Desmarca o que registros de fora ainda usam. Devolve quantos ficaram.
 * @param {SqlClient} client @param {Catalog} catalog */
export async function keepRowsUsedByOthers(client, catalog) {
  let kept = 0;
  for (let changed = 1; changed;) {
    changed = 0;
    for (const fk of catalog.foreignKeys.filter((key) => !OUTSIDE.has(key.from) && !OUTSIDE.has(key.to))) {
      const { rowCount } = await client.query(`DELETE FROM company_rows c USING ${quoteName(fk.to)} d
        WHERE c.tbl = ${quoteText(fk.to)} AND c.id = d.id AND EXISTS (
          SELECT 1 FROM ${quoteName(fk.from)} s WHERE ${joinOn(fk, 's', 'd')}
            AND NOT EXISTS (SELECT 1 FROM company_rows x WHERE x.tbl = ${quoteText(fk.from)} AND x.id = s.id))`);
      changed += rowCount ?? 0;
    }
    kept += changed;
  }
  return kept;
}
