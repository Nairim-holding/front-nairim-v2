import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { databaseNameFrom, databaseUrl, quoteName, quoteText, transaction, withClient } from './connection.mjs';

/** Mesma trava do `prisma migrate deploy`: os dois nunca rodam juntos num banco. */
const MIGRATION_LOCK = 72707369;
/** Cria `CompanyDatabase` e a trava de escrita no banco central. */
const REGISTRY_MIGRATION = '20261223000000_company_databases';
const AI_ROLE = 'nairim_ai_ro';
/** O mesmo de scripts/ai-readonly-role.sql. */
const AI_CONNECTIONS = 20;

/**
 * Tabelas que mandam no banco central para todas as empresas. No banco de uma
 * empresa só existem cópias mínimas de empresa e usuário (ver identity.mjs).
 */
export const IDENTITY_TABLES = [
  'Company', 'CompanyBranding', 'User', 'UserGroup', 'UserGroupPermission', 'UserAccessSchedule',
  'WhatsappConnection', 'PublicSiteSettings',
];

const MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id" VARCHAR(36) PRIMARY KEY NOT NULL,
  "checksum" VARCHAR(64) NOT NULL,
  "finished_at" TIMESTAMPTZ,
  "migration_name" VARCHAR(255) NOT NULL,
  "logs" TEXT,
  "rolled_back_at" TIMESTAMPTZ,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0
)`;

/**
 * Lê a estrutura do disco. Na imagem de produção os arquivos vêm do
 * `outputFileTracingIncludes` (next.config.ts).
 * @param {string} [root]
 * @returns {Promise<import('./types').DatabaseStructure>}
 */
export async function loadStructure(root = process.cwd()) {
  const directory = path.join(root, 'prisma', 'migrations');
  const [baseline, aiGrants, entries] = await Promise.all([
    readFile(path.join(root, 'prisma', 'company-database.sql'), 'utf8'),
    readFile(path.join(root, 'scripts', 'ai-readonly-grants.sql'), 'utf8'),
    readdir(directory, { withFileTypes: true }),
  ]);
  const names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const migrations = await Promise.all(names.map(async (name) => {
    const content = await readFile(path.join(directory, name, 'migration.sql'));
    return { name, sql: content.toString('utf8'), checksum: createHash('sha256').update(content).digest('hex') };
  }));
  const included = [...baseline.matchAll(/^-- migration: (\S+)\s*$/gm)].map((match) => match[1]);
  const missing = included.filter((name) => !names.includes(name));
  if (!included.length || missing.length) {
    throw new Error(`prisma/company-database.sql não bate com prisma/migrations (${missing.join(', ') || 'lista vazia'}).`);
  }
  return { baseline, included, migrations, aiGrants };
}

/** @param {import('./types').Migration} migration */
const recordSql = (migration) => `INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at, applied_steps_count)
  VALUES (${quoteText(randomUUID())}, ${quoteText(migration.checksum)}, ${quoteText(migration.name)}, now(), 1)`;

/**
 * @param {import('./types').SqlClient} client
 * @param {import('./types').DatabaseStructure} structure
 */
export async function pendingMigrations(client, structure) {
  const { rows } = await client.query(
    'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
  );
  const applied = new Set(rows.map((row) => row.migration_name));
  return structure.migrations.filter((migration) => !applied.has(migration.name));
}

/**
 * Ajustes que valem só no banco de uma empresa. Idempotente.
 * @param {import('./types').SqlClient} client
 * @param {import('./types').DatabaseStructure} structure
 */
async function settle(client, structure) {
  // As cópias de empresa e usuário não são cadastro: gravá-las não é um evento
  // de auditoria (o evento verdadeiro já saiu do banco central).
  const { rows: tables } = await client.query(
    `SELECT DISTINCT c.relname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
     WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND c.relnamespace = 'public'::regnamespace AND c.relname = ANY($1::text[])`,
    [IDENTITY_TABLES],
  );
  for (const { relname } of tables) await client.query(`ALTER TABLE ${quoteName(relname)} DISABLE TRIGGER USER`);

  const { rows: [role] } = await client.query(
    'SELECT current_database() AS database, rolconnlimit AS connections FROM pg_roles WHERE rolname = $1', [AI_ROLE],
  );
  if (role) {
    await client.query(`GRANT CONNECT ON DATABASE ${quoteName(role.database)} TO ${AI_ROLE}`);
    await client.query(structure.aiGrants);
    // O limite antigo foi pensado para um banco só. Outra sessão pode estar fazendo o mesmo ajuste agora.
    if (role.connections >= 0 && role.connections < AI_CONNECTIONS) {
      await client.query(`ALTER ROLE ${AI_ROLE} CONNECTION LIMIT ${AI_CONNECTIONS}`).catch(() => {});
    }
  }
}

/**
 * @template T
 * @param {import('./types').SqlClient} client
 * @param {() => Promise<T>} work
 */
async function withMigrationLock(client, work) {
  await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK]);
  try {
    return await work();
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => {});
  }
}

/**
 * Migration e registro no mesmo envio: uma transação implícita só, como no Prisma.
 * @param {import('./types').SqlClient} client
 * @param {import('./types').Migration} migration
 * @param {string} [before]
 */
async function applyMigration(client, migration, before = '') {
  try {
    await client.query(`${before}${migration.sql}\n;\n${recordSql(migration)}`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw new Error(`Migration ${migration.name} falhou: ${error instanceof Error ? error.message : error}`, { cause: error });
  }
}

/**
 * Aplica as migrations que faltam. Pode rodar a qualquer momento e em paralelo:
 * a trava deixa um só trabalhar e o seguinte não encontra nada pendente.
 * @param {import('./types').SqlClient} client
 * @param {import('./types').DatabaseStructure} structure
 * @returns {Promise<string[]>} nomes aplicados
 */
export async function migrateCompanyDatabase(client, structure) {
  return withMigrationLock(client, async () => {
    const pending = await pendingMigrations(client, structure);
    for (const migration of pending) await applyMigration(client, migration);
    await settle(client, structure);
    return pending.map((migration) => migration.name);
  });
}

/**
 * Prepara o banco central para ter empresas em outros bancos. É a migration do
 * Prisma, gravada no histórico dele: quem chegar depois não repete. As outras
 * migrations do banco central seguem o caminho de sempre.
 * @param {import('./types').SqlClient} central
 * @param {import('./types').DatabaseStructure} structure
 * @returns {Promise<boolean>} `false` se já estava pronto
 */
export async function prepareCentralDatabase(central, structure) {
  return withMigrationLock(central, async () => {
    await central.query(MIGRATIONS_TABLE);
    const migration = (await pendingMigrations(central, structure)).find(({ name }) => name === REGISTRY_MIGRATION);
    if (!migration) return false;
    const { rows: [{ exists }] } = await central.query(`SELECT to_regclass('"CompanyDatabase"') IS NOT NULL AS exists`);
    if (exists) await central.query(recordSql(migration));
    // Passa por todas as tabelas: com alguma ocupada, desiste em vez de segurar o sistema.
    else await applyMigration(central, migration, `SET LOCAL lock_timeout = '10s';\n`);
    return !exists;
  });
}

/**
 * Nome do banco: `<central>_<slug>_<início do id>`, no limite de 63 do
 * PostgreSQL. Não muda quando o slug é editado.
 * @param {string} baseUrl @param {{ id: string, slug: string }} company
 */
export function companyDatabaseName(baseUrl, company) {
  const clean = (/** @type {string} */ text) => text.normalize('NFD').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const id = clean(company.id).replaceAll('_', '').slice(0, 8);
  return `${databaseNameFrom(baseUrl)}_${clean(company.slug)}`.slice(0, 50) + `_${id}`;
}

/** Nunca aponta para o central nem para um banco que não seja de empresa.
 * @param {string} baseUrl @param {string} name */
function assertCompanyDatabaseName(baseUrl, name) {
  if (!name.startsWith(`${databaseNameFrom(baseUrl)}_`)) throw new Error(`${name} não é banco de empresa deste sistema.`);
}

/** @param {string} baseUrl @param {string} name */
export async function dropCompanyDatabase(baseUrl, name) {
  assertCompanyDatabaseName(baseUrl, name);
  await withClient(baseUrl, (admin) => admin.query(`DROP DATABASE IF EXISTS ${quoteName(name)} WITH (FORCE)`));
}

/**
 * Cria o banco vazio com a estrutura completa. Falhou no meio = banco removido.
 * @param {string} baseUrl
 * @param {{ id: string, slug: string }} company
 * @param {import('./types').DatabaseStructure} structure
 * @returns {Promise<string>} nome do banco criado
 */
export async function createCompanyDatabase(baseUrl, company, structure) {
  const wanted = companyDatabaseName(baseUrl, company);
  assertCompanyDatabaseName(baseUrl, wanted);
  const name = await withClient(baseUrl, async (admin) => {
    const { rows: existing } = await admin.query('SELECT datname FROM pg_database WHERE left(datname, $2) = $1', [wanted, wanted.length]);
    const taken = new Set(existing.map((row) => row.datname));
    let free = wanted;
    for (let n = 2; taken.has(free); n += 1) free = `${wanted}_${n}`;

    // Mesma codificação e ordenação do banco central.
    const { rows: [central] } = await admin.query(`SELECT pg_encoding_to_char(encoding) AS encoding, datcollate, datctype, datlocprovider::text AS provider
      FROM pg_database WHERE datname = current_database()`);
    const locale = central.provider === 'c'
      ? ` LC_COLLATE ${quoteText(central.datcollate)} LC_CTYPE ${quoteText(central.datctype)}` : '';
    await admin.query(`CREATE DATABASE ${quoteName(free)} TEMPLATE template0 ENCODING ${quoteText(central.encoding)}${locale}`);
    return free;
  });

  try {
    await withClient(databaseUrl(baseUrl, name), async (client) => {
      const included = new Set(structure.included);
      await transaction(client, async () => {
        await client.query(structure.baseline);
        await client.query(MIGRATIONS_TABLE);
        for (const migration of structure.migrations) if (included.has(migration.name)) await client.query(recordSql(migration));
      });
      await migrateCompanyDatabase(client, structure);
      await client.query(`REVOKE CONNECT, TEMPORARY ON DATABASE ${quoteName(name)} FROM PUBLIC`);
    });
    return name;
  } catch (error) {
    await dropCompanyDatabase(baseUrl, name).catch(() => {});
    throw error;
  }
}
