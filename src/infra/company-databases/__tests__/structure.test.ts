import { PGlite } from '@electric-sql/pglite';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CENTRAL_MODELS } from '@/infra/database/central-context';
import { readCatalog, tablesWithoutOwner } from '../engine/rows.mjs';
import { IDENTITY_TABLES, loadStructure } from '../engine/structure.mjs';
import type { DatabaseStructure, SqlClient } from '../engine/types';

/**
 * O que uma migration nova precisa respeitar para valer também nos bancos das
 * empresas. Cada falha aqui diz o que fazer.
 */
describe('banco por empresa: estrutura', () => {
  let structure: DatabaseStructure;
  let company: PGlite;
  let schema: PGlite;
  const rows = async <T>(db: PGlite, sql: string) => (await db.query<T>(sql)).rows;

  beforeAll(async () => {
    structure = await loadStructure();
    [company, schema] = [new PGlite(), new PGlite()];
    const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
    const fromSchema = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema.prisma', '--script'], {
      encoding: 'utf8', env: { ...process.env, DATABASE_URL: 'postgresql://build:build@127.0.0.1:5432/build' }, timeout: 60_000,
    });
    await schema.exec(fromSchema);
    await company.exec(structure.baseline);
    for (const migration of structure.migrations) if (!structure.included.includes(migration.name)) await company.exec(migration.sql);
  }, 90_000);
  afterAll(async () => { await Promise.all([company?.close(), schema?.close()]); });

  it('prisma/company-database.sql + migrations = prisma/schema.prisma (mudou o schema? crie a migration)', async () => {
    // Em coluna de lista o Prisma não escreve NOT NULL; a produção tem. Não é diferença.
    const columns = `SELECT format('%s.%s %s%s', table_name, column_name, udt_name,
        CASE WHEN is_nullable = 'NO' AND data_type <> 'ARRAY' THEN ' obrigatória' ELSE '' END) AS name
      FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1`;
    const enums = `SELECT format('%s.%s', t.typname, e.enumlabel) AS name FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid ORDER BY 1`;
    for (const sql of [columns, enums]) expect(await rows(company, sql)).toEqual(await rows(schema, sql));
  });

  it('toda tabela de negócio tem a trava contra gravação no banco errado (copie o gatilho da migration 20261223000000)', async () => {
    const catalog = await readCatalog(company as unknown as SqlClient);
    const guarded = await rows<{ name: string }>(company, `SELECT c.relname AS name FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE t.tgname = 'nairim_company_database_guard' ORDER BY c.relname`);
    expect(guarded.map((row) => row.name).sort()).toEqual([...catalog.business].sort());
    // Tabela sem company_id: diga em rows.mjs (PARENTS) de que registro ela depende.
    expect(tablesWithoutOwner(catalog)).toEqual([]);
  });

  it('o roteador e o motor concordam sobre o que fica no banco central', () => {
    expect([...CENTRAL_MODELS].sort()).toEqual([...IDENTITY_TABLES, 'CompanyDatabase'].sort());
  });

  it('migration que altera dados libera a trava, senão falha quando uma empresa já saiu do banco central', () => {
    const changesData = structure.migrations.filter(({ name, sql }) => name > '20261223000000_company_databases'
      && /^\s*(UPDATE|DELETE\s+FROM|INSERT\s+INTO)\b/im.test(sql) && !sql.includes(`SET LOCAL nairim.company_database_maintenance = 'on'`));
    expect(changesData.map(({ name }) => name)).toEqual([]);
  });
});
