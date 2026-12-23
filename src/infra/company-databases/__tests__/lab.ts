import { randomUUID } from 'node:crypto';
import { databaseUrl, quoteName, transaction, withClient } from '../engine/connection.mjs';
import { readCatalog } from '../engine/rows.mjs';
import { loadStructure } from '../engine/structure.mjs';
import type { SqlClient } from '../engine/types';

/**
 * Servidor PostgreSQL descartável dos testes de banco por empresa. Precisa ser
 * real (vários bancos e conexões), por isso não usa PGlite. No GitHub Actions é
 * um serviço do workflow; localmente:
 *
 *   docker run -d --rm --name nairim-test-pg -p 127.0.0.1:55440:5432 \
 *     -e POSTGRES_USER=nairim -e POSTGRES_PASSWORD=test postgres:16-alpine
 *   COMPANY_DATABASE_TEST_URL=postgresql://nairim:test@127.0.0.1:55440/postgres
 *
 * Sem a variável, os testes que dependem dele são pulados.
 */
export const TEST_SERVER_URL = process.env.COMPANY_DATABASE_TEST_URL ?? '';

/** `registry: false` = banco de antes dos bancos por empresa. */
export async function createCentralDatabase({ registry = true } = {}): Promise<{ url: string; drop: () => Promise<void> }> {
  const name = `cdt_${randomUUID().slice(0, 8)}`;
  await withClient(TEST_SERVER_URL, (client) => client.query(`CREATE DATABASE ${quoteName(name)} TEMPLATE template0`));
  const url = databaseUrl(TEST_SERVER_URL, name);
  const structure = await loadStructure();
  await withClient(url, async (client) => {
    await client.query(structure.baseline);
    for (const { name: migration, sql } of structure.migrations) {
      if (!structure.included.includes(migration) && (registry || migration !== '20261223000000_company_databases')) await client.query(sql);
    }
  });
  return {
    url,
    drop: () => withClient(TEST_SERVER_URL, async (client) => {
      const { rows } = await client.query('SELECT datname FROM pg_database WHERE left(datname, $2) = $1', [name, name.length]);
      for (const { datname } of rows) await client.query(`DROP DATABASE IF EXISTS ${quoteName(datname)} WITH (FORCE)`);
    }),
  };
}

export async function addCompany(client: SqlClient, id: string, users: { id: string; role?: string }[]): Promise<void> {
  await client.query(`INSERT INTO "Company" (id, name, slug, updated_at) VALUES ($1, $1, $1, now())`, [id]);
  for (const user of users) {
    await client.query(`INSERT INTO "User" (id, company_id, name, email, password, birth_date, gender, role, updated_at)
      VALUES ($1, $2, $1, $1 || '@teste.local', 'hash-secreto', '1990-01-01', 'OTHER', $3::"Role", now())`, [user.id, id, user.role ?? 'ADMIN']);
  }
}

/** Valores que as regras (CHECK) de cada tabela aceitam. */
const FIXED: Record<string, unknown> = {
  'Repair.event_type': 'REPAIR', 'Repair.status': 'PLANNED', 'Repair.problem_type': 'ELECTRICAL', 'Repair.problem_types': ['ELECTRICAL'],
  'RepairMedia.stage': 'BEFORE', 'RepairItem.kind': 'LABOR', 'OpenFinanceConnection.profile': 'PF',
};

const valueFor = (type: string, label: string | null, id: string): unknown => {
  if (label) return label;
  if (type.endsWith('[]')) return ['a', 'ç "2"'];
  if (type.startsWith('character varying') || type === 'text') return id.slice(0, Number(/\((\d+)\)/.exec(type)?.[1] ?? 200));
  if (type.startsWith('numeric')) return '12.10';
  if (type === 'double precision') return -23.550520123456789;
  if (type === 'integer' || type === 'bigint' || type === 'smallint') return 7;
  if (type === 'boolean') return false;
  if (type === 'date') return '2026-02-28';
  if (type.startsWith('timestamp')) return '2026-02-28T23:59:59.123';
  if (type === 'uuid') return randomUUID();
  // JSON `null` não é campo vazio: a cópia precisa manter a diferença.
  if (type === 'jsonb' || type === 'json') return 'null';
  throw new Error(`Sem valor de teste para o tipo ${type}`);
};

export const rowId = (company: string, table: string) => `${company}-${table}`;

/**
 * Uma linha em CADA tabela de negócio, ligada às demais da mesma empresa. Sai do
 * catálogo, então uma tabela nova entra sozinha nos testes de cópia.
 */
export async function fillEveryTable(client: SqlClient, company: string, userId: string): Promise<string[]> {
  const catalog = await readCatalog(client);
  const { rows: columns } = await client.query(`SELECT c.relname AS tbl, a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type,
      (SELECT e.enumlabel FROM pg_enum e WHERE e.enumtypid = a.atttypid ORDER BY e.enumsortorder LIMIT 1) AS label
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace`);
  await transaction(client, async () => {
    await client.query('SET LOCAL session_replication_role = replica');
    for (const table of catalog.business) {
      const values = columns.filter((column) => column.tbl === table && column.name !== 'sequential_id').map((column) => {
        const parent = catalog.foreignKeys.find((fk) => fk.from === table && fk.fromColumns.includes(column.name) && fk.to !== 'Company');
        const value = FIXED[`${table}.${column.name}`] ?? (column.name === 'id' ? rowId(company, table)
          : column.name === 'company_id' ? company
          : parent ? (parent.to === 'User' ? userId : rowId(company, parent.to))
          : valueFor(column.type, column.label, rowId(company, table)));
        return { name: quoteName(column.name), value };
      });
      await client.query(`INSERT INTO ${quoteName(table)} (${values.map((v) => v.name).join(', ')})
        VALUES (${values.map((_, i) => `$${i + 1}`).join(', ')})`, values.map((v) => v.value));
    }
  });
  return catalog.business;
}

/** Conteúdo das tabelas em texto nativo do PostgreSQL, sem passar pelo motor. */
export async function snapshot(client: SqlClient, tables: string[], company: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const table of tables) {
    const { rows: [{ columns }] } = await client.query(
      `SELECT string_agg(quote_ident(attname), ', ' ORDER BY attname) AS columns FROM pg_attribute
       WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped`, [quoteName(table)]);
    const { rows } = await client.query(`SELECT ROW(${columns})::text AS row FROM ${quoteName(table)} WHERE starts_with(id, $1) ORDER BY id COLLATE "C"`, [`${company}-`]);
    result[table] = rows.map((row) => row.row).join('\n');
  }
  return result;
}
