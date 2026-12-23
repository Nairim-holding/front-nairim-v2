import { fileURLToPath } from 'node:url';
import { databaseUrl, withClient } from '../src/infra/company-databases/engine/connection.mjs';
import {
  CompanyDatabaseError, moveToOwnDatabase, purgeCentralCopy, returnToCentralDatabase,
} from '../src/infra/company-databases/engine/move.mjs';
import {
  dropCompanyDatabase, loadStructure, migrateCompanyDatabase, pendingMigrations, prepareCentralDatabase,
} from '../src/infra/company-databases/engine/structure.mjs';

const USAGE = `Bancos de dados por empresa. Guia: docs/plataforma/bancos-por-empresa/_index.md

  status                      onde estão os dados de cada empresa
  migrate                     prepara o banco central e atualiza a estrutura dos bancos de empresa (roda no deploy)
  move <slug>... | --all      leva empresas do banco central para um banco próprio
  return <slug>               volta uma empresa para o banco central
  purge <slug> --confirm      apaga do banco central a cópia antiga de quem já mudou
  drop <banco> --confirm      apaga um banco de empresa que não está em uso

  Local:     node --env-file=.env scripts/company-databases.mjs status
  Produção:  docker exec front-nairim-app node scripts/company-databases.mjs status
`;

const [command, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((arg) => arg.startsWith('--')));
const names = rest.filter((arg) => !arg.startsWith('--'));
const baseUrl = process.env.DATABASE_URL ?? '';
const root = fileURLToPath(new URL('..', import.meta.url));

/** @returns {never} */
function stop(message) {
  throw new CompanyDatabaseError(message);
}

async function listCompanies() {
  return withClient(baseUrl, async (central) => {
    const { rows: [{ ready }] } = await central.query(`SELECT to_regclass('"CompanyDatabase"') IS NOT NULL AS ready`);
    if (!ready) stop('Este banco ainda não está preparado para bancos por empresa. Rode antes: migrate');
    const { rows } = await central.query(`SELECT c.id, c.name, c.slug, c.deleted_at IS NOT NULL AS deleted, d.database_name, d.status,
        (SELECT pg_size_pretty(pg_database_size(p.oid)) FROM pg_database p WHERE p.datname = d.database_name) AS size
      FROM "Company" c LEFT JOIN "CompanyDatabase" d ON d.company_id = c.id ORDER BY c.name`);
    return rows;
  });
}

async function listUnusedDatabases() {
  return withClient(baseUrl, async (central) => (await central.query(`SELECT datname FROM pg_database
    WHERE left(datname, length(current_database()) + 1) = current_database() || '_'
      AND datname NOT IN (SELECT database_name FROM "CompanyDatabase") ORDER BY datname`)).rows.map((row) => row.datname));
}

async function findCompany(slug) {
  return (await listCompanies()).find((company) => company.slug === slug || company.id === slug) ?? stop(`Empresa "${slug}" não encontrada.`);
}

async function onlyCompany() {
  if (names.length !== 1) stop(`Informe o slug de uma empresa. Exemplo: ${command} minha-empresa`);
  return findCompany(names[0]);
}

async function status() {
  const structure = await loadStructure(root);
  const table = [];
  for (const company of await listCompanies()) {
    let pending = '';
    if (company.status === 'ACTIVE' && company.size) {
      pending = (await withClient(databaseUrl(baseUrl, company.database_name), (client) => pendingMigrations(client, structure))).length || '';
    }
    table.push({
      Empresa: company.name + (company.deleted ? ' (excluída)' : ''), Slug: company.slug,
      Dados: !company.status ? 'banco central' : company.status === 'ACTIVE' ? 'banco próprio' : 'mudança em andamento',
      Banco: company.database_name ?? '', Tamanho: company.database_name ? company.size ?? 'NÃO EXISTE' : '', 'Migrations pendentes': pending,
    });
  }
  console.table(table);
  const unused = await listUnusedDatabases();
  if (unused.length) console.log(`Bancos sem empresa (sobra de uma volta ao central): ${unused.join(', ')}`);
}

async function migrate() {
  const structure = await loadStructure(root);
  const prepared = await withClient(baseUrl, (central) => prepareCentralDatabase(central, structure));
  console.log(`Banco central: ${prepared ? 'preparado' : 'em dia'}`);
  let failed = 0;
  for (const company of await listCompanies()) {
    if (company.status !== 'ACTIVE') continue;
    try {
      const applied = await withClient(databaseUrl(baseUrl, company.database_name), (client) => migrateCompanyDatabase(client, structure));
      console.log(`${company.name}: ${applied.length ? `aplicadas ${applied.join(', ')}` : 'em dia'}`);
    } catch (error) {
      failed += 1;
      console.error(`${company.name}: ${error.message}`);
    }
  }
  if (failed) stop(`${failed} banco(s) não atualizado(s).`);
}

function printReport({ databaseName, total, seconds, warnings }) {
  console.log(`  ${total} registros copiados e conferidos em ${seconds}s. Banco: ${databaseName}`);
  for (const warning of warnings) console.log(`  Aviso: ${warning}`);
}

async function move() {
  const structure = await loadStructure(root);
  const companies = flags.has('--all')
    ? (await listCompanies()).filter((company) => !company.status && !company.deleted)
    : await Promise.all(names.map(findCompany));
  if (!companies.length) stop('Nenhuma empresa para mover.');
  for (const company of companies) {
    console.log(`${company.name}: movendo...`);
    printReport(await moveToOwnDatabase({ baseUrl, companyId: company.id, structure }));
  }
}

async function giveBack() {
  const company = await onlyCompany();
  console.log(`${company.name}: voltando para o banco central...`);
  printReport(await returnToCentralDatabase({ baseUrl, companyId: company.id }));
  console.log(`  O banco próprio ficou travado, como cópia de segurança. Para apagar: drop ${company.database_name} --confirm`);
}

async function purge() {
  const company = await onlyCompany();
  if (!flags.has('--confirm')) stop(`Isto apaga do banco central a cópia antiga de ${company.name}. Faça um backup e repita com --confirm.`);
  const { deleted, kept } = await purgeCentralCopy({ baseUrl, companyId: company.id });
  console.log(`${company.name}: ${Object.values(deleted).reduce((sum, n) => sum + n, 0)} registros apagados do banco central, ${kept} mantidos por ainda serem citados por outra empresa.`);
}

async function drop() {
  const [name] = names;
  if (!(await listUnusedDatabases()).includes(name)) stop(`"${name ?? ''}" não é um banco de empresa sem uso. Veja a lista em: status`);
  if (!flags.has('--confirm')) stop(`Isto apaga o banco ${name}. Repita com --confirm.`);
  await dropCompanyDatabase(baseUrl, name);
  console.log(`${name} apagado.`);
}

const commands = { status, migrate, move, return: giveBack, purge, drop };
if (!commands[command]) {
  console.log(USAGE);
  process.exitCode = command ? 1 : 0;
} else {
  try {
    if (!baseUrl) stop('Defina DATABASE_URL.');
    await commands[command]();
  } catch (error) {
    // Falha esperada traz a explicação pronta; as outras precisam do detalhe técnico.
    console.error(error instanceof CompanyDatabaseError ? error.message : error);
    process.exitCode = 1;
  }
}
