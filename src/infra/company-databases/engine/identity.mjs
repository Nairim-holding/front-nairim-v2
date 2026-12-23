import { transaction } from './connection.mjs';

/**
 * Cópias mínimas de empresa e usuário no banco de uma empresa.
 *
 * O cadastro verdadeiro fica no banco central. Aqui existe só o que as chaves
 * estrangeiras (favoritos, conversas, documentos...) e os gatilhos de auditoria
 * precisam. Senha, telefone, grupo e permissões nunca são copiados.
 */

const USER_COLUMNS = 'id, company_id, name, email, role, is_active, created_at, updated_at, deleted_at';
const COMPANY_COLUMNS = 'id, name, slug, is_active, created_at, updated_at, deleted_at, db_quota_mb';

/**
 * Quem pode aparecer no banco desta empresa: usuários dela, quem tem acesso a
 * ela, quem já está lá e quem for pedido em `userIds`.
 * @param {import('./types').SqlClient} central
 * @param {string} companyId
 * @param {string[]} userIds
 * @param {string[]} companyIds
 */
async function readIdentity(central, companyId, userIds, companyIds) {
  const { rows: [{ users }] } = await central.query(
    `SELECT coalesce(json_agg(u), '[]')::text AS users FROM (
       SELECT ${USER_COLUMNS} FROM "User"
       WHERE company_id = $1 OR role = 'SUPER_ADMIN' OR all_companies_access
          OR $1 = ANY(allowed_company_ids) OR id = ANY($2::text[])) u`, [companyId, userIds]);
  const homes = JSON.parse(users).map((/** @type {{ company_id: string }} */ user) => user.company_id);
  const { rows: [{ companies }] } = await central.query(
    // O slug das outras empresas não é usado aqui; o id no lugar evita disputa pelo índice único.
    `SELECT coalesce(json_agg(c), '[]')::text AS companies FROM (
       SELECT ${COMPANY_COLUMNS.replace('slug', `CASE WHEN id = $1 THEN slug ELSE id END AS slug`)} FROM "Company"
       WHERE id = ANY($2::text[])) c`, [companyId, [...new Set([companyId, ...companyIds, ...homes])]]);
  return { users, companies };
}

/**
 * Grava as cópias. Idempotente; só escreve o que mudou.
 * @param {import('./types').SqlClient} company conexão com o banco da empresa
 * @param {{ users: string, companies: string }} identity
 * @returns {Promise<string[]>} ids de usuário presentes no banco
 */
async function writeIdentity(company, identity) {
  return transaction(company, async () => {
    await company.query(`SELECT pg_advisory_xact_lock(hashtext('company-database-identity'))`);
    await company.query(
      `INSERT INTO "Company" (${COMPANY_COLUMNS}) SELECT ${COMPANY_COLUMNS} FROM json_populate_recordset(NULL::"Company", $1::json)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, slug = EXCLUDED.slug, is_active = EXCLUDED.is_active,
         deleted_at = EXCLUDED.deleted_at, db_quota_mb = EXCLUDED.db_quota_mb, updated_at = EXCLUDED.updated_at
       WHERE ("Company".name, "Company".slug, "Company".is_active, "Company".deleted_at, "Company".db_quota_mb)
         IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.slug, EXCLUDED.is_active, EXCLUDED.deleted_at, EXCLUDED.db_quota_mb)`,
      [identity.companies]);
    // E-mail é único por empresa: quem ainda segura o e-mail de outro sai da frente antes.
    await company.query(
      `UPDATE "User" u SET email = u.id FROM json_populate_recordset(NULL::"User", $1::json) n
       WHERE u.company_id = n.company_id AND u.email = n.email AND u.id <> n.id`, [identity.users]);
    await company.query(
      `INSERT INTO "User" (${USER_COLUMNS}, password, birth_date, gender)
       SELECT ${USER_COLUMNS}, '', DATE '1900-01-01', 'OTHER' FROM json_populate_recordset(NULL::"User", $1::json)
       ON CONFLICT (id) DO UPDATE SET company_id = EXCLUDED.company_id, name = EXCLUDED.name, email = EXCLUDED.email,
         role = EXCLUDED.role, is_active = EXCLUDED.is_active, deleted_at = EXCLUDED.deleted_at, updated_at = EXCLUDED.updated_at
       WHERE ("User".company_id, "User".name, "User".email, "User".role, "User".is_active, "User".deleted_at)
         IS DISTINCT FROM (EXCLUDED.company_id, EXCLUDED.name, EXCLUDED.email, EXCLUDED.role, EXCLUDED.is_active, EXCLUDED.deleted_at)`,
      [identity.users]);
    const { rows } = await company.query('SELECT id FROM "User"');
    return rows.map((row) => row.id);
  });
}

/**
 * @param {import('./types').SqlClient} central
 * @param {import('./types').SqlClient} company
 * @param {string} companyId
 * @param {{ userIds?: string[], companyIds?: string[] }} [extra] outros citados pelos dados da empresa
 */
export async function syncIdentity(central, company, companyId, { userIds = [], companyIds = [] } = {}) {
  const { rows } = await company.query('SELECT id FROM "User"');
  return writeIdentity(company, await readIdentity(central, companyId, [...userIds, ...rows.map((row) => row.id)], companyIds));
}
