import { execFile } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseUrl, withClient } from '../engine/connection.mjs';
import { moveToOwnDatabase, purgeCentralCopy, recoverCompanyDatabase, returnToCentralDatabase } from '../engine/move.mjs';
import { createCompanyDatabase, loadStructure, migrateCompanyDatabase, pendingMigrations, prepareCentralDatabase } from '../engine/structure.mjs';
import type { DatabaseStructure, SqlClient } from '../engine/types';
import { TEST_SERVER_URL, addCompany, createCentralDatabase, fillEveryTable, rowId, snapshot } from './lab';

/** O motor de criar, mover, devolver e limpar bancos, contra um PostgreSQL de verdade. */
describe.skipIf(!TEST_SERVER_URL)('banco por empresa: motor', () => {
  let central: Awaited<ReturnType<typeof createCentralDatabase>>;
  let structure: DatabaseStructure;
  let tables: string[];

  const onCentral = <T>(work: (client: SqlClient) => Promise<T>) => withClient(central.url, work);
  const onOwn = <T>(name: string, work: (client: SqlClient) => Promise<T>) => withClient(databaseUrl(central.url, name), work);
  const registry = () => onCentral(async (client) => (await client.query('SELECT * FROM "CompanyDatabase" ORDER BY company_id')).rows);
  const databases = () => onCentral(async (client) => (await client.query('SELECT datname FROM pg_database WHERE starts_with(datname, current_database())')).rows.length);
  const move = (companyId: string) => moveToOwnDatabase({ baseUrl: central.url, companyId, structure });

  beforeAll(async () => {
    structure = await loadStructure();
    central = await createCentralDatabase();
    await onCentral(async (client) => {
      await addCompany(client, 'alfa', [{ id: 'ana' }, { id: 'root', role: 'SUPER_ADMIN' }]);
      await addCompany(client, 'beta', [{ id: 'bia' }]);
      tables = await fillEveryTable(client, 'alfa', 'ana');
      await fillEveryTable(client, 'beta', 'bia');
    });
  }, 60_000);
  afterAll(() => central?.drop(), 30_000);

  it('move todas as tabelas sem perder nem alterar nada, e devolve igual', async () => {
    const before = await onCentral((client) => snapshot(client, tables, 'alfa'));
    expect(Object.values(before).every(Boolean)).toBe(true);
    const report = await move('alfa');
    expect(report.warnings).toEqual([]);
    expect(Object.keys(report.rows).sort()).toEqual([...tables].sort());
    expect(await registry()).toMatchObject([{ company_id: 'alfa', database_name: report.databaseName, status: 'ACTIVE' }]);

    await onOwn(report.databaseName, async (own) => {
      expect(await snapshot(own, tables, 'alfa')).toEqual(before);
      expect(await snapshot(own, tables, 'beta')).toEqual(Object.fromEntries(tables.map((table) => [table, ''])));
      // Só cópias mínimas de identidade: sem senha e sem auditoria duplicada.
      expect((await own.query('SELECT id, password, user_group_id FROM "User" ORDER BY id')).rows)
        .toEqual([{ id: 'ana', password: '', user_group_id: null }, { id: 'root', password: '', user_group_id: null }]);
      expect((await own.query('SELECT count(*)::int AS n FROM "AuditLogOutbox"')).rows[0].n).toBe(0);
      // Os numeradores seguem de onde pararam.
      expect((await own.query(`INSERT INTO "Supplier" (id, company_id, legal_name, trade_name, updated_at) VALUES ('novo', 'alfa', 'Novo', 'Novo', now()) RETURNING sequential_id > 1 AS ok`)).rows[0].ok).toBe(true);
    });
    await expect(move('alfa')).rejects.toThrow('já usa o banco');

    const after = await onOwn(report.databaseName, async (own) => {
      await own.query(`UPDATE "Property" SET title = 'alterado depois da mudança' WHERE company_id = 'alfa'`);
      return snapshot(own, tables, 'alfa');
    });
    const back = await returnToCentralDatabase({ baseUrl: central.url, companyId: 'alfa' });
    expect(back.total).toBe(report.total + 1);
    expect(await registry()).toEqual([]);
    expect(await onCentral((client) => snapshot(client, tables, 'alfa'))).toEqual(after);
    expect(after.Property).toContain('alterado depois da mudança');
    // A auditoria que ainda não tinha saído do banco da empresa veio junto.
    expect(await onCentral(async (client) => (await client.query(`SELECT count(*)::int AS n FROM "AuditLogOutbox" WHERE table_name = 'Property' AND company_id = 'alfa'`)).rows[0].n)).toBe(1);
  }, 60_000);

  it('recusa no central qualquer escrita nos dados de quem já mudou, inclusive em tabela filha', async () => {
    const { databaseName } = await move('alfa');
    await onCentral(async (client) => {
      for (const table of tables) {
        await expect(client.query(`UPDATE "${table}" SET id = id WHERE id = '${rowId('alfa', table)}'`), table).rejects.toThrow('NAIRIM_COMPANY_DATABASE');
        await expect(client.query(`DELETE FROM "${table}" WHERE id = '${rowId('alfa', table)}'`), table).rejects.toThrow('NAIRIM_COMPANY_DATABASE');
        expect((await client.query(`UPDATE "${table}" SET id = id WHERE id = '${rowId('beta', table)}'`)).rowCount, table).toBe(1);
      }
      expect((await client.query(`UPDATE "User" SET name = 'Ana' WHERE id = 'ana'`)).rowCount).toBe(1);
      // Migration de dados futura: libera dentro da própria transação, inclusive no envio único do Prisma.
      await client.query(`SET LOCAL nairim.company_database_maintenance = 'on'; UPDATE "Property" SET title = title WHERE company_id = 'alfa'`);
      await expect(client.query(`UPDATE "Property" SET title = title WHERE company_id = 'alfa'`)).rejects.toThrow('NAIRIM_COMPANY_DATABASE');
    });
    await returnToCentralDatabase({ baseUrl: central.url, companyId: 'alfa' });
    await onOwn(databaseName, (own) => expect(own.query(`UPDATE "Property" SET title = title WHERE company_id = 'alfa'`)).rejects.toThrow('NAIRIM_COMPANY_DATABASE'));
  }, 60_000);

  it('espera a transação que já estava aberta e leva o que ela gravou', async () => {
    await onCentral(async (writer) => {
      await writer.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      await writer.query('SELECT 1 FROM "CompanyDatabase"');
      const moving = move('beta');
      await new Promise((resolve) => setTimeout(resolve, 2500));
      // Começou antes da trava e não a enxerga: a cópia precisa esperar por ela.
      await writer.query(`UPDATE "Property" SET title = 'gravado durante a mudança' WHERE company_id = 'beta'`);
      await writer.query('COMMIT');
      const { databaseName } = await moving;
      expect((await onOwn(databaseName, (own) => own.query(`SELECT title FROM "Property" WHERE company_id = 'beta'`))).rows[0].title).toBe('gravado durante a mudança');
    });
    await returnToCentralDatabase({ baseUrl: central.url, companyId: 'beta' });
  }, 60_000);

  it('uma falha no meio não muda nada e não deixa banco para trás', async () => {
    const count = await databases();
    await onCentral((client) => client.query('ALTER TABLE "Property" RENAME COLUMN title TO title_antigo'));
    await expect(move('alfa')).rejects.toThrow('Falta: Property.title');
    await onCentral((client) => client.query('ALTER TABLE "Property" RENAME COLUMN title_antigo TO title'));
    expect(await registry()).toEqual([]);
    expect(await databases()).toBe(count);
  }, 60_000);

  it('desfaz sozinho a cópia de um processo que morreu, sem tocar numa em andamento', async () => {
    const name = await createCompanyDatabase(central.url, { id: 'alfa', slug: 'alfa' }, structure);
    await onCentral(async (client) => {
      await client.query(`INSERT INTO "CompanyDatabase" (company_id, database_name, status) VALUES ('alfa', $1, 'MIGRATING')`, [name]);
      await client.query(`SELECT pg_advisory_lock(hashtext('company-database'), hashtext('alfa'))`);
      await expect(recoverCompanyDatabase(central.url, 'alfa')).rejects.toThrow('em andamento');
      expect(await registry()).toHaveLength(1);
    });
    const count = await databases();
    await recoverCompanyDatabase(central.url, 'alfa');
    expect(await registry()).toEqual([]);
    expect(await databases()).toBe(count - 1);
  }, 60_000);

  it('leva junto o registro de outra empresa que a empresa cita e o preserva na limpeza', async () => {
    await onCentral((client) => client.query(`UPDATE "Transaction" SET financial_institution_id = 'alfa-FinancialInstitution' WHERE id = 'beta-Transaction'`));
    const beta = await move('beta');
    expect(beta.warnings).toEqual([expect.stringContaining('1 registro(s) de FinancialInstitution')]);
    await move('alfa');
    const purged = await purgeCentralCopy({ baseUrl: central.url, companyId: 'alfa' });
    // A cópia antiga de beta, ainda no central, cita a conta de alfa.
    expect(purged.kept).toBeGreaterThan(0);
    await onCentral(async (client) => {
      expect((await client.query(`SELECT id FROM "FinancialInstitution" WHERE company_id = 'alfa'`)).rows).toEqual([{ id: 'alfa-FinancialInstitution' }]);
      expect((await client.query(`SELECT count(*)::int AS n FROM "Property" WHERE company_id = 'alfa'`)).rows[0].n).toBe(0);
      expect((await client.query(`SELECT count(*)::int AS n FROM "Property" WHERE company_id = 'beta'`)).rows[0].n).toBe(1);
    });
    // Mesmo depois da limpeza o caminho de volta funciona.
    await returnToCentralDatabase({ baseUrl: central.url, companyId: 'alfa' });
    await returnToCentralDatabase({ baseUrl: central.url, companyId: 'beta' });
    await onCentral(async (client) => expect((await client.query('SELECT count(*)::int AS n FROM "Property"')).rows[0].n).toBe(2));
  }, 60_000);

  it('aplica num banco já criado só as migrations que faltam, uma vez, mesmo em paralelo', async () => {
    const name = await createCompanyDatabase(central.url, { id: 'gama', slug: 'Gama & Cia. Ltda' }, structure);
    expect(name).toMatch(/_gama_cia_ltda_gama$/);
    const newer = { ...structure, migrations: [...structure.migrations, { name: '99990101000000_futura', checksum: 'x', sql: 'CREATE TABLE "Futura" (id text PRIMARY KEY);' }] };
    const results = await Promise.all([1, 2, 3].map(() => onOwn(name, (own) => migrateCompanyDatabase(own, newer))));
    expect(results.flat()).toEqual(['99990101000000_futura']);
    const broken = { ...newer, migrations: [...newer.migrations, { name: '99990102000000_quebrada', checksum: 'x', sql: 'CREATE TABLE "Meia" (id text); SELECT 1/0;' }] };
    await onOwn(name, async (own) => {
      await expect(migrateCompanyDatabase(own, broken)).rejects.toThrow('99990102000000_quebrada falhou');
      expect((await own.query(`SELECT to_regclass('"Meia"') AS t`)).rows[0].t).toBeNull();
      expect(await pendingMigrations(own, broken)).toHaveLength(1);
    });
  }, 60_000);

  it('prepara um banco central de antes dos bancos por empresa, uma vez, mesmo em paralelo', async () => {
    const old = await createCentralDatabase({ registry: false });
    const prepare = () => withClient(old.url, (client) => prepareCentralDatabase(client, structure));
    try {
      expect((await Promise.all([prepare(), prepare()])).sort()).toEqual([false, true]);
      await withClient(old.url, async (client) => {
        // A tabela veio por outro caminho e só falta anotar no histórico do Prisma.
        await client.query('DELETE FROM "_prisma_migrations"');
        expect(await prepare()).toBe(false);
        expect((await client.query('SELECT migration_name FROM "_prisma_migrations"')).rows).toEqual([{ migration_name: '20261223000000_company_databases' }]);
      });
    } finally {
      await old.drop();
    }
  }, 60_000);

  it('linha de comando: prepara, move, limpa, devolve e apaga, e recusa o que seria engano', async () => {
    const old = await createCentralDatabase({ registry: false });
    const run = (...args: string[]) => new Promise<{ code: number; output: string }>((resolve) => {
      execFile(process.execPath, ['scripts/company-databases.mjs', ...args], { env: { ...process.env, DATABASE_URL: old.url } },
        (error, stdout, stderr) => resolve({ code: Number(error?.code ?? 0), output: stdout + stderr }));
    });
    const expectRun = async (code: number, output: string, ...args: string[]) =>
      expect(await run(...args), args.join(' ')).toEqual({ code, output: expect.stringContaining(output) });
    try {
      await withClient(old.url, async (client) => {
        await addCompany(client, 'alfa', [{ id: 'ana' }]);
        await addCompany(client, 'beta', [{ id: 'bia' }]);
        await fillEveryTable(client, 'alfa', 'ana');
      });
      const names = async () => (await withClient(old.url, (client) => client.query('SELECT database_name FROM "CompanyDatabase" ORDER BY company_id'))).rows.map((row) => row.database_name);

      await expectRun(1, 'Rode antes: migrate', 'status');
      await expectRun(0, 'Banco central: preparado', 'migrate');
      await expectRun(1, 'Nenhuma empresa para mover', 'move');
      await expectRun(1, '"gama" não encontrada', 'move', 'gama');
      await expectRun(0, `${tables.length} registros copiados e conferidos`, 'move', '--all');
      const [alfa, beta] = await names();
      await expectRun(0, 'banco próprio', 'status');
      await expectRun(0, 'alfa: em dia', 'migrate');
      await expectRun(1, 'repita com --confirm', 'purge', 'alfa');
      await expectRun(0, `${tables.length} registros apagados do banco central, 0 mantidos`, 'purge', 'alfa', '--confirm');
      await expectRun(1, 'não é um banco de empresa sem uso', 'drop', alfa, '--confirm');
      await expectRun(0, `${tables.length} registros copiados e conferidos`, 'return', 'alfa');
      expect(await names()).toEqual([beta]);
      await expectRun(1, 'Repita com --confirm', 'drop', alfa);
      await expectRun(0, `${alfa} apagado`, 'drop', alfa, '--confirm');
      await expectRun(1, 'Bancos de dados por empresa', 'comando-errado');
      expect(await withClient(old.url, async (client) => (await client.query(`SELECT count(*)::int AS n FROM "Property" WHERE company_id = 'alfa'`)).rows[0].n)).toBe(1);
    } finally {
      await old.drop();
    }
  }, 60_000);
});
