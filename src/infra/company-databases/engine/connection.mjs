import pg from 'pg';

/**
 * Conexões diretas (fora do Prisma) para criar, atualizar e mover bancos de
 * empresa. Este diretório é `.mjs` puro, só com `pg` e Node: o mesmo código roda
 * no app e em `scripts/company-databases.mjs`, dentro da imagem de produção.
 */

/** @param {string} name */
export const quoteName = (name) => `"${name.replaceAll('"', '""')}"`;
/** @param {string} value */
export const quoteText = (value) => `'${value.replaceAll("'", "''")}'`;

/**
 * Mesmo servidor, usuário e senha, outro banco.
 * @param {string} baseUrl @param {string} databaseName
 */
export function databaseUrl(baseUrl, databaseName) {
  const url = new URL(baseUrl);
  url.pathname = `/${encodeURIComponent(databaseName)}`;
  return url.toString();
}

/** @param {string} url */
export const databaseNameFrom = (url) => decodeURIComponent(new URL(url).pathname.slice(1));

/**
 * @template T
 * @param {string} url
 * @param {(client: import('./types').SqlClient) => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function withClient(url, work) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000, application_name: 'company-databases' });
  // Sem ouvinte, a queda de uma conexão parada derrubaria o processo inteiro.
  client.on('error', () => {});
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end().catch(() => {});
  }
}

/**
 * Empresas com banco próprio, segundo o banco central. `null` = a migration do
 * registro ainda não chegou nele, então todas estão no central.
 * @param {string} baseUrl
 * @returns {Promise<import('./types').CompanyDatabaseRow[] | null>}
 */
export async function readRegistry(baseUrl) {
  return withClient(baseUrl, async (central) => {
    const { rows: [{ ready }] } = await central.query(`SELECT to_regclass('"CompanyDatabase"') IS NOT NULL AS ready`);
    return ready ? (await central.query('SELECT company_id, database_name, status FROM "CompanyDatabase"')).rows : null;
  });
}

/**
 * Banco onde estão os dados da empresa. Para scripts que falam direto com o PostgreSQL.
 * @param {string} baseUrl @param {string} companyId
 */
export async function companyDatabaseUrl(baseUrl, companyId) {
  const own = (await readRegistry(baseUrl))?.find((row) => row.company_id === companyId && row.status === 'ACTIVE');
  return own ? databaseUrl(baseUrl, own.database_name) : baseUrl;
}

/**
 * Transação com rollback em qualquer falha.
 * @template T
 * @param {import('./types').SqlClient} client
 * @param {() => Promise<T>} work
 * @param {string} [begin]
 * @returns {Promise<T>}
 */
export async function transaction(client, work, begin = 'BEGIN') {
  await client.query(begin);
  try {
    const result = await work();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}
