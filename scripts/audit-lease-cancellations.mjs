import { Client } from 'pg';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { databaseUrl, readRegistry, withClient } from '../src/infra/company-databases/engine/connection.mjs';

// Usage: node --env-file=.env scripts/audit-lease-cancellations.mjs
// Optional: --company=UUID --contract=4169/23 --details --output=.tmp-e2e/correcoes48/lease-audit.json
// No writes are permitted by PostgreSQL during this audit. Details are opt-in
// and contain identifiers only, never credentials, names or addresses.
const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const companyId = option('company') || null;
const contractNumber = option('contract') || '4169/23';

async function audit(client, companies) {
  await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await client.query("SET LOCAL statement_timeout = '15s'");
  const { rows: columns } = await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'Transaction' AND column_name = 'canceled_at'");
  const hasCanceledMarker = columns.length > 0;
  const activeMarker = hasCanceledMarker ? 'AND t.canceled_at IS NULL' : '';
  const { rows: summary } = await client.query(`
    SELECT l.company_id,
      COUNT(*) FILTER (WHERE t.status = 'PENDING' AND t.effective_date >= l.canceled_at::date)::int AS pending_on_or_after_cancellation,
      COALESCE(SUM(t.amount) FILTER (WHERE t.status = 'PENDING' AND t.effective_date >= l.canceled_at::date), 0)::text AS amount_on_or_after_cancellation,
      COUNT(*) FILTER (WHERE t.status = 'PENDING' AND t.effective_date < l.canceled_at::date)::int AS pending_before_cancellation,
      COUNT(*) FILTER (WHERE t.status = 'COMPLETED' AND t.effective_date >= l.canceled_at::date)::int AS settled_on_or_after_cancellation,
      COUNT(DISTINCT l.id) FILTER (WHERE l.canceled_at IS NULL)::int AS canceled_contract_without_cancellation_date
    FROM "Transaction" t JOIN "Lease" l ON l.id = t.lease_id AND l.company_id = t.company_id
    WHERE l.status = 'CANCELED' AND t.deleted_at IS NULL AND t.is_cancellation_charge = false
      ${activeMarker} AND l.company_id = ANY($1)
    GROUP BY l.company_id ORDER BY l.company_id`, [companies]);
  const { rows: citedContract } = await client.query(`
    SELECT l.company_id, l.contract_number, l.status::text AS contract_status,
      to_char(t.event_date, 'MM/YYYY') AS reference,
      COUNT(t.id)::int AS transactions,
      COUNT(t.id) FILTER (WHERE t.lease_id IS NULL)::int AS legacy_without_link,
      COUNT(*) FILTER (WHERE t.deleted_at IS NULL AND t.status = 'PENDING')::int AS active_pending,
      COUNT(*) FILTER (WHERE t.deleted_at IS NULL AND t.status = 'COMPLETED')::int AS active_settled,
      COUNT(*) FILTER (WHERE t.deleted_at IS NOT NULL)::int AS deleted
    FROM "Lease" l LEFT JOIN "Transaction" t ON t.company_id = l.company_id AND (
      t.lease_id = l.id OR (t.lease_id IS NULL AND
        (regexp_match(lower(t.description), 'contrato[[:space:]]+([[:alnum:]]+(/[[:alnum:]]+)*)'))[1] = lower(l.contract_number)
        AND 1 = (SELECT COUNT(*) FROM "Lease" candidate WHERE candidate.company_id = l.company_id
          AND candidate.deleted_at IS NULL AND lower(candidate.contract_number) = lower(l.contract_number))))
    WHERE l.contract_number = $2 AND l.company_id = ANY($1)
    GROUP BY l.company_id, l.contract_number, l.status, to_char(t.event_date, 'MM/YYYY')
    ORDER BY l.company_id, reference`, [companies, contractNumber]);
  const { rows: legacy } = await client.query(`
    WITH candidates AS (
      SELECT t.id, t.company_id, t.amount, t.status, t.effective_date,
        (regexp_match(lower(t.description), 'contrato[[:space:]]+([[:alnum:]]+(/[[:alnum:]]+)*)'))[1] AS contract_number
      FROM "Transaction" t
      WHERE t.lease_id IS NULL AND t.deleted_at IS NULL AND t.is_transfer = false
        AND t.company_id = ANY($1)
    ), matched AS (
      SELECT t.id, t.company_id, t.amount, COUNT(l.id)::int AS matches,
        BOOL_OR(l.status = 'CANCELED' AND t.status = 'PENDING' AND t.effective_date >= l.canceled_at::date) AS pending_after_cancellation
      FROM candidates t JOIN "Lease" l ON l.company_id = t.company_id
        AND lower(l.contract_number) = t.contract_number AND l.deleted_at IS NULL
      GROUP BY t.id, t.company_id, t.amount
    )
    SELECT company_id, COUNT(*) FILTER (WHERE matches = 1)::int AS unambiguous_unlinked,
      COUNT(*) FILTER (WHERE matches > 1)::int AS ambiguous_unlinked,
      COUNT(*) FILTER (WHERE matches = 1 AND pending_after_cancellation)::int AS unlinked_pending_on_or_after_cancellation
    FROM matched GROUP BY company_id ORDER BY company_id`, [companies]);
  const { rows: integrity } = await client.query(`
    SELECT COUNT(*)::int AS cross_company_lease_links
    FROM "Transaction" t JOIN "Lease" l ON l.id = t.lease_id
    WHERE t.company_id <> l.company_id AND t.company_id = ANY($1)`, [companies]);
  const { rows: overlaps } = await client.query(`
    WITH monthly AS (
      SELECT t.company_id, t.lease_id, date_trunc('month', t.event_date) AS month,
        CASE WHEN c.type = 'INCOME' AND lower(t.description) LIKE '%aluguel%' THEN 'rent'
          WHEN c.type = 'EXPENSE' AND lower(t.description) LIKE '%comiss%' THEN 'commission' END AS kind,
        BOOL_OR(t.installment_number IS NULL) AS has_manual,
        BOOL_OR(t.installment_number IS NOT NULL) AS has_generated
      FROM "Transaction" t JOIN "Category" c ON c.id = t.category_id AND c.company_id = t.company_id
      WHERE t.lease_id IS NOT NULL AND t.deleted_at IS NULL ${activeMarker}
        AND t.company_id = ANY($1)
      GROUP BY t.company_id, t.lease_id, date_trunc('month', t.event_date),
        CASE WHEN c.type = 'INCOME' AND lower(t.description) LIKE '%aluguel%' THEN 'rent'
          WHEN c.type = 'EXPENSE' AND lower(t.description) LIKE '%comiss%' THEN 'commission' END
    ) SELECT company_id, COUNT(*)::int AS months_requiring_overlap_review
      FROM monthly WHERE kind IS NOT NULL AND has_manual AND has_generated GROUP BY company_id ORDER BY company_id`, [companies]);
  const result = { hasCanceledMarker, summary, citedContract, legacy, overlaps, crossCompanyLeaseLinks: integrity[0].cross_company_lease_links };
  if (process.argv.includes('--details')) {
    result.details = (await client.query(`
      SELECT t.id AS transaction_id, l.id AS lease_id, l.company_id,
        to_char(t.event_date, 'MM/YYYY') AS reference, t.effective_date::text AS due_date, t.amount::text
      FROM "Transaction" t JOIN "Lease" l ON l.id = t.lease_id AND l.company_id = t.company_id
      WHERE l.status = 'CANCELED' AND t.deleted_at IS NULL AND t.status = 'PENDING'
        AND t.is_cancellation_charge = false AND t.effective_date >= l.canceled_at::date
        ${activeMarker} AND l.company_id = ANY($1)
      ORDER BY t.effective_date, t.id LIMIT 200`, [companies])).rows;
  }
  return result;
}

async function auditDatabase(connectionString, companies) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000, query_timeout: 20000, application_name: 'nairim-readonly-lease-audit' });
  try {
    await client.connect();
    return await audit(client, companies);
  } finally {
    await client.end();
  }
}

try {
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) throw Object.assign(new Error(), { code: 'DATABASE_URL_MISSING' });
  // Cada empresa é lida no banco onde os dados dela estão: o central pode guardar uma cópia antiga de quem já tem banco próprio.
  const companies = companyId ? [companyId]
    : (await withClient(baseUrl, (central) => central.query('SELECT id FROM "Company"'))).rows.map((row) => row.id);
  const own = (await readRegistry(baseUrl) ?? []).filter((row) => row.status === 'ACTIVE' && companies.includes(row.company_id));
  const parts = [await auditDatabase(baseUrl, companies.filter((id) => !own.some((row) => row.company_id === id)))];
  for (const row of own) parts.push(await auditDatabase(databaseUrl(baseUrl, row.database_name), [row.company_id]));

  const compare = (a, b) => (a < b ? -1 : Number(a > b));
  const byCompany = (key) => parts.flatMap((part) => part[key]).sort((a, b) => compare(a.company_id, b.company_id));
  const report = {
    auditedAt: new Date().toISOString(), readOnly: true, hasCanceledMarker: parts.every((part) => part.hasCanceledMarker),
    note: 'Pendências anteriores podem ser legítimas. Vencimentos posteriores exigem revisão, inclusive seleções intencionais do modal; nenhum registro foi alterado.',
    summary: byCompany('summary'), citedContract: byCompany('citedContract'), legacy: byCompany('legacy'), overlaps: byCompany('overlaps'),
    integrity: { cross_company_lease_links: parts.reduce((sum, part) => sum + part.crossCompanyLeaseLinks, 0) },
  };
  if (process.argv.includes('--details')) {
    report.details = parts.flatMap((part) => part.details)
      .sort((a, b) => compare(a.due_date, b.due_date) || compare(a.transaction_id, b.transaction_id)).slice(0, 200);
  }
  const serialized = JSON.stringify(report, null, 2);
  const output = option('output');
  if (output) {
    const destination = path.resolve(output);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, serialized + '\n');
  }
  console.log(serialized);
} catch (error) {
  const code = error.code ?? (/timeout|timed out/i.test(String(error.message)) ? 'CONNECTION_TIMEOUT' : 'AUDIT_FAILED');
  console.error(JSON.stringify({ readOnly: true, completed: false, code, message: 'Auditoria não concluída. Verifique a conexão e a versão do banco. Nenhum registro foi alterado.' }));
  process.exitCode = 1;
}
