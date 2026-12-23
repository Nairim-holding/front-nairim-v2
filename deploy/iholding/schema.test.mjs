import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { bootstrap, readBootstrapConfig } from './bootstrap.mjs';
import { assertDatabaseTarget, loadInitialSchema, initializeDatabase } from './init-database.mjs';
const prismaCli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');

// PostgreSQL embarcado ja presente no lockfile via Prisma. Nao conecta em
// bancos externos. Valida SQL, constraints, triggers e cadastro inicial juntos.
test('banco vazio recebe schema atual, auditoria e administrador autenticavel', async () => {
  const db = new PGlite();
  const server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
  let client;
  try {
    const schemaSql = execFileSync(process.execPath, [
      prismaCli, 'migrate', 'diff', '--from-empty',
      '--to-schema', 'prisma/schema.prisma', '--script',
    ], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: 'postgresql://build:build@127.0.0.1:5432/build' }, timeout: 120000 });
    const artifacts = await loadInitialSchema(schemaSql);
    await server.start();
    const connectionString = `postgresql://postgres@${server.getServerConn()}/postgres?sslmode=disable`;
    client = new pg.Client({ connectionString });
    await client.connect();
    assert.equal(await initializeDatabase(client, artifacts), true);
    for (const constraint of ['Repair_problem_types_check', 'RepairItem_kind_check', 'RepairItem_amount_check', 'OpenFinanceConnection_profile_check', 'OpenFinanceConnection_account_check', 'CompanyDatabase_status_check']) {
      assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM pg_constraint WHERE conname=$1', [constraint])).rows[0].n, 1);
    }
    for (const table of ['Repair', 'RepairMedia', 'RepairItem', 'RepairProfessional', 'AdjustmentIndexValue', 'LeaseNotification', 'LeaseExpiryReminder', 'Favorite', 'UserColumnPreference', 'UserDashboardLayout', 'OpenFinanceConnection', 'CompanyDatabase']) {
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE p.proname='nairim_write_audit_log' AND t.tgrelid=$1::regclass", [`"${table}"`])).rows[0].n, 1, table);
    }
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='AuditAction' AND e.enumlabel IN ('EXPORT', 'IMPORT')")).rows[0].n, 2);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM pg_indexes WHERE indexname IN ('Transaction_reporting_effective_idx', 'Transaction_reporting_event_idx', 'Property_reporting_created_idx', 'Lease_reporting_start_idx')")).rows[0].n, 4);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM "_prisma_migrations"')).rows[0].count, artifacts.migrations.length);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM pg_trigger WHERE tgrelid='\"Transaction\"'::regclass AND tgname='transaction_statement_order' AND tgenabled='O'")).rows[0].n, 1);
    assert.equal((await db.query("SELECT to_regclass('transaction_statement_order_seq') IS NOT NULL AS ready")).rows[0].ready, true);
    // Mesma trava das migrations: toda tabela de negocio, nenhuma de identidade.
    const guarded = (await db.query("SELECT tgrelid::regclass::text AS name FROM pg_trigger WHERE tgname='nairim_company_database_guard'")).rows.map(row => row.name.replaceAll('"', ''));
    assert.ok(guarded.includes('Transaction') && guarded.includes('Property') && guarded.length > 50, `${guarded.length} tabelas`);
    for (const table of ['Company', 'User', 'PublicSiteSettings', 'AuditLogOutbox', '_prisma_migrations']) assert.ok(!guarded.includes(table), table);
    const config = readBootstrapConfig({
      DATABASE_URL: 'postgresql://iholding:test@iholding-postgres:5432/iholding_db',
      NEXT_PUBLIC_COMPANY_SLUG: 'iholding', NEXT_PUBLIC_COMPANY_NAME: 'I Holding',
      BOOTSTRAP_ADMIN_NAME: 'Operador', BOOTSTRAP_ADMIN_EMAIL: 'operador@example.com',
      BOOTSTRAP_ADMIN_PASSWORD: 'only-for-tests-123456789',
      BOOTSTRAP_ADMIN_BIRTH_DATE: '1990-01-01', BOOTSTRAP_ADMIN_GENDER: 'OTHER',
    });
    await bootstrap(client, config);
    const { rows } = await db.query('SELECT u.email, u.password, u.role, c.slug, b.app_title FROM "User" u JOIN "Company" c ON u.company_id=c.id JOIN "CompanyBranding" b ON b.company_id=c.id');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].slug, 'iholding');
    assert.equal(rows[0].app_title, 'I Holding');
    assert.equal(rows[0].role, 'SUPER_ADMIN');
    assert.equal(await bcrypt.compare(config.BOOTSTRAP_ADMIN_PASSWORD, rows[0].password), true);
    for (const table of ['Property', 'Lease', 'Transaction']) {
      assert.equal((await db.query(`SELECT COUNT(*)::int AS count FROM "${table}"`)).rows[0].count, 0);
    }
    assert.ok((await db.query('SELECT COUNT(*)::int AS count FROM "AuditLogOutbox"')).rows[0].count > 0);
    await bootstrap(client, { ...config, BOOTSTRAP_ADMIN_PASSWORD: 'changed-only-for-tests' });
    assert.equal((await db.query('SELECT password FROM "User"')).rows[0].password, rows[0].password);
    assert.equal(await initializeDatabase(client, artifacts), false);
    const audit = (await db.query('SELECT new_values FROM "AuditLogOutbox" WHERE table_name=$1', ['User'])).rows[0];
    assert.ok(audit);
    assert.equal('password' in audit.new_values, false);
    assert.throws(() => assertDatabaseTarget('postgresql://nairim:test@postgres:5432/nairim_db'), /somente/);
    await client.end();
    client = null;
    const migrate = await promisify(execFile)(process.execPath, [
      prismaCli, 'migrate', 'deploy',
    ], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: connectionString }, timeout: 60000 });
    assert.match(migrate.stdout, /No pending migrations/);
  } finally {
    if (client) await client.end();
    await server.stop();
    await db.close();
  }
});
