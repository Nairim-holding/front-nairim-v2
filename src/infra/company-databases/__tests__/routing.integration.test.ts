import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { databaseUrl, withClient } from '../engine/connection.mjs';
import { moveToOwnDatabase, purgeCentralCopy } from '../engine/move.mjs';
import { loadStructure, pendingMigrations } from '../engine/structure.mjs';
import type { SqlClient } from '../engine/types';
import { TEST_SERVER_URL, addCompany, createCentralDatabase, fillEveryTable } from './lab';

const state = vi.hoisted(() => ({
  token: '',
  env: {
    DATABASE_URL: '', NODE_ENV: 'test', COMPANY_DATABASES_ENABLED: true, COMPANY_DATABASE_POOL_MAX: 3,
    JWT_SECRET: 'segredo-de-teste', JWT_EXPIRES_IN: '8h', DEFAULT_DB_QUOTA_MB: 10,
  },
}));
vi.mock('@/infra/config/env', () => ({ env: state.env }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (name === 'authToken' ? { value: state.token } : undefined) }),
  headers: async () => new Headers({ 'x-real-ip': '10.0.0.1' }),
}));
vi.mock('@/infra/database/mongodb', () => ({
  logsCollection: async () => ({ countDocuments: async () => 3, deleteMany: async () => ({ deletedCount: 3 }) }),
  logsDatabase: async () => ({ collection: () => ({ findOne: async () => ({ selection: { mode: 'all' }, cutoff: new Date(), count: 3 }), deleteOne: async () => {} }) }),
}));
vi.mock('@/infra/storage/minio-storage', () => ({ minioStorage: { copy: async (file: string) => `${file}-copia`, delete: async () => {} } }));

/** O sistema de verdade (repositórios e casos de uso) sobre vários bancos PostgreSQL. */
describe.skipIf(!TEST_SERVER_URL)('banco por empresa: sistema', { timeout: 60_000 }, () => {
  let central: Awaited<ReturnType<typeof createCentralDatabase>>;
  let prisma: typeof import('@/infra/database/prisma').default;
  let Prisma: typeof import('@/generated/prisma/client').Prisma;
  let runWithTenant: typeof import('@/infra/database/tenant-context').runWithTenant;
  let runWithAuditActor: typeof import('@/infra/database/audit-context').runWithAuditActor;
  let runWithReportingCompanies: typeof import('@/infra/database/reporting-context').runWithReportingCompanies;
  let registry: typeof import('../registry');
  let companyUseCases: typeof import('@/infra/factories/company-factory').companyUseCases;
  const database: Record<string, string> = {};

  const onCentral = <T>(work: (client: SqlClient) => Promise<T>) => withClient(central.url, work);
  const onOwn = <T>(company: string, work: (client: SqlClient) => Promise<T>) => withClient(databaseUrl(central.url, database[company]), work);
  const value = async (client: SqlClient, sql: string, values?: unknown[]) => Object.values((await client.query(sql, values)).rows[0] ?? {})[0];
  /** Como numa requisição: empresa da sessão e autor da auditoria. */
  const as = <T>(company: string, user: string, fn: () => Promise<T>) =>
    runWithTenant(company, () => runWithAuditActor({ id: user, name: user, email: `${user}@teste.local`, company_id: company, ip: '10.0.0.1' }, fn));
  /** Para o que abre a própria sessão (telas e actions). */
  const signIn = async (user: string, company: string) => {
    const { jwtService } = await import('@/infra/auth/jwt-service');
    state.token = jwtService.sign({ id: user, name: user, email: `${user}@teste.local`, role: 'SUPER_ADMIN', company_id: company });
  };
  const move = async (company: string) => {
    database[company] = (await moveToOwnDatabase({ baseUrl: central.url, companyId: company, structure: await loadStructure() })).databaseName;
  };
  const databaseCount = () => onCentral((client) => value(client, 'SELECT count(*)::int FROM pg_database WHERE starts_with(datname, current_database())'));

  beforeAll(async () => {
    central = await createCentralDatabase();
    state.env.DATABASE_URL = central.url;
    await onCentral(async (client) => {
      await addCompany(client, 'alfa', [{ id: 'ana' }, { id: 'root', role: 'SUPER_ADMIN' }]);
      await addCompany(client, 'beta', [{ id: 'bia' }]);
      await addCompany(client, 'gama', [{ id: 'gil' }]);
      for (const [company, user] of [['alfa', 'ana'], ['beta', 'bia'], ['gama', 'gil']]) await fillEveryTable(client, company, user);
      // Registros ativos: o preenchimento usa também a coluna de exclusão.
      await client.query(`DO $$ DECLARE t text; BEGIN
        FOR t IN SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'deleted_at' LOOP
          EXECUTE format('UPDATE %I SET deleted_at = NULL WHERE deleted_at IS NOT NULL', t);
        END LOOP; END $$`);
      // Volume para os relatórios consolidados: datas e valores repetidos e vazios entre as empresas.
      for (const company of ['beta', 'gama']) {
        await client.query(`INSERT INTO "Transaction" (id, company_id, event_date, effective_date, installment_number, description, amount, status, category_id, financial_institution_id, updated_at)
          SELECT $1 || '-t' || lpad(n::text, 2, '0'), $1, DATE '2026-01-01' + n % 7, DATE '2026-02-01' + n, CASE WHEN n % 4 > 0 THEN n % 6 END,
            'Lançamento ' || n % 5, (n * 10.1)::numeric(14,2), CASE WHEN n % 3 = 0 THEN 'PENDING' ELSE 'COMPLETED' END::"TransactionStatus",
            $1 || '-Category', $1 || '-FinancialInstitution', now() FROM generate_series(1, 20) n`, [company]);
      }
    });
    await move('alfa');
    // Sem a cópia antiga, qualquer leitura que errasse de banco voltaria vazia.
    await purgeCentralCopy({ baseUrl: central.url, companyId: 'alfa' });

    ({ default: prisma } = await import('@/infra/database/prisma'));
    ({ Prisma } = await import('@/generated/prisma/client'));
    ({ runWithTenant } = await import('@/infra/database/tenant-context'));
    ({ runWithAuditActor } = await import('@/infra/database/audit-context'));
    ({ runWithReportingCompanies } = await import('@/infra/database/reporting-context'));
    ({ companyUseCases } = await import('@/infra/factories/company-factory'));
    registry = await import('../registry');
  }, 120_000);
  afterAll(async () => { await prisma?.$disconnect(); await central?.drop(); }, 60_000);

  it('cada model é lido no banco certo', async () => {
    const { CENTRAL_MODELS } = await import('@/infra/database/central-context');
    type Reader = { findMany(args?: object): Promise<{ id: string }[]> };
    for (const model of Object.values(Prisma.ModelName)) {
      if (CENTRAL_MODELS.has(model) || model === 'AuditLogOutbox') continue;
      const delegate = (prisma as unknown as Record<string, Reader>)[model[0].toLowerCase() + model.slice(1)];
      const rows = await runWithTenant('alfa', () => delegate.findMany());
      expect(rows.map((row) => row.id.split('-')[0]), model).toEqual(['alfa']);
    }
    // Usuário vem do central (com senha), não da cópia mínima do banco da empresa.
    expect(await runWithTenant('alfa', () => prisma.user.findMany({ select: { id: true, password: true }, orderBy: { id: 'asc' } })))
      .toEqual([{ id: 'ana', password: 'hash-secreto' }, { id: 'root', password: 'hash-secreto' }]);
    expect(await runWithTenant('beta', () => prisma.property.findMany({ select: { id: true } }))).toEqual([{ id: 'beta-Property' }]);
  });

  it('grava no banco da empresa, com a auditoria e o autor', async () => {
    await as('alfa', 'ana', () => prisma.property.update({ where: { id: 'alfa-Property' }, data: { title: 'Casa nova' } }));
    await onOwn('alfa', async (own) => {
      expect(await value(own, `SELECT title FROM "Property"`)).toBe('Casa nova');
      expect((await own.query(`SELECT company_id, user_id, user_email, ip, action, new_values->>'title' AS title FROM "AuditLogOutbox" WHERE table_name = 'Property'`)).rows)
        .toEqual([{ company_id: 'alfa', user_id: 'ana', user_email: 'ana@teste.local', ip: '10.0.0.1', action: 'UPDATE', title: 'Casa nova' }]);
    });
    expect(await onCentral((client) => value(client, `SELECT count(*)::int FROM "Property" WHERE company_id = 'alfa'`))).toBe(0);
    await expect(as('alfa', 'ana', () => prisma.property.update({ where: { id: 'beta-Property' }, data: { title: 'invasão' } }))).rejects.toThrow();
  });

  it('transação vale no banco da empresa, desfaz tudo e continua lendo usuários no central', async () => {
    await expect(as('alfa', 'ana', () => prisma.$transaction(async (tx) => {
      await tx.property.update({ where: { id: 'alfa-Property' }, data: { title: 'não pode ficar' } });
      expect(await tx.user.findUnique({ where: { id: 'ana' }, select: { password: true } })).toEqual({ password: 'hash-secreto' });
      expect(await tx.$queryRaw`SELECT current_database() AS name`).toEqual([{ name: database.alfa }]);
      throw new Error('desistiu');
    }))).rejects.toThrow('desistiu');
    expect(await onOwn('alfa', (own) => value(own, `SELECT title FROM "Property"`))).toBe('Casa nova');
    // Usuário não teria como ser desfeito junto: recusa em vez de gravar pela metade.
    await expect(as('alfa', 'ana', () => prisma.$transaction((tx) => tx.user.update({ where: { id: 'ana' }, data: { name: 'x' } })))).rejects.toThrow('runOnCentralDatabase');
  });

  it('usuário novo ou alterado chega ao banco da empresa antes da próxima gravação', async () => {
    await as('alfa', 'root', () => prisma.user.create({ data: {
      id: 'novo', company_id: 'alfa', name: 'Novo', email: 'novo@teste.local', password: 'outro-hash', birth_date: new Date('1990-01-01'), gender: 'OTHER',
    } }));
    await as('alfa', 'novo', () => prisma.favorite.create({ data: { company_id: 'alfa', user_id: 'novo', property_id: 'alfa-Property' } }));
    await as('alfa', 'root', () => prisma.user.update({ where: { id: 'novo' }, data: { name: 'Renomeado' } }));
    await as('alfa', 'novo', () => prisma.property.update({ where: { id: 'alfa-Property' }, data: { title: 'Casa' } }));
    const [favorite] = await runWithTenant('alfa', () => prisma.favorite.findMany({ where: { user_id: 'novo' }, include: { user: true } }));
    expect(favorite.user).toMatchObject({ name: 'Renomeado', email: 'novo@teste.local', password: '' });
    expect(await onCentral((client) => value(client, `SELECT count(*)::int FROM "User" WHERE id = 'novo' AND password = 'outro-hash'`))).toBe(1);
  });

  it('empresa editada, desativada e reativada continua no mesmo banco', async () => {
    await as('alfa', 'root', () => companyUseCases.update.execute('alfa', { name: 'Alfa Ltda', slug: 'alfa-ltda', db_quota_mb: 50, primary_color: '#112233' }));
    await as('alfa', 'root', () => companyUseCases.remove.execute('alfa'));
    const company = await as('alfa', 'root', () => companyUseCases.restore.execute('alfa'));
    expect(company).toMatchObject({ name: 'Alfa Ltda', slug: 'alfa-ltda', db_quota_mb: 50 });
    expect(await companyUseCases.getById.execute('alfa')).toMatchObject({ has_own_database: true, branding: { primary_color: '#112233' } });
    await as('alfa', 'ana', () => prisma.property.update({ where: { id: 'alfa-Property' }, data: { title: 'Casa 2' } }));
    expect((await onOwn('alfa', (own) => own.query(`SELECT name, slug, db_quota_mb FROM "Company" WHERE id = 'alfa'`))).rows)
      .toEqual([{ name: 'Alfa Ltda', slug: 'alfa-ltda', db_quota_mb: 50 }]);
    expect((await companyUseCases.list.execute({})).data.map((row) => [row.id, row.has_own_database]).sort())
      .toEqual([['alfa', true], ['beta', false], ['gama', false]]);
  });

  it('relatório consolidado dá o mesmo resultado antes e depois da mudança', async () => {
    const reports = () => runWithReportingCompanies(['beta', 'gama'], async () => JSON.parse(JSON.stringify([
      await prisma.transaction.findMany({ orderBy: [{ event_date: 'desc' }, { id: 'asc' }], include: { category: true } }),
      await prisma.transaction.findMany({ orderBy: [{ installment_number: 'asc' }, { id: 'desc' }], skip: 5, take: 9, select: { id: true } }),
      await prisma.transaction.findMany({ orderBy: [{ installment_number: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }], take: 7, select: { id: true } }),
      await prisma.transaction.findMany({ orderBy: { description: 'asc' }, distinct: ['description'], select: { description: true } }),
      await prisma.transaction.findFirst({ where: { amount: { lt: 100 } }, orderBy: [{ amount: 'desc' }, { id: 'asc' }] }),
      await prisma.transaction.count({ where: { status: 'PENDING' } }),
      await prisma.transaction.aggregate({ _sum: { amount: true }, _min: { effective_date: true }, _max: { amount: true }, _count: { installment_number: true } }),
      await prisma.transaction.groupBy({ by: ['status', 'description'], _sum: { amount: true }, _count: { _all: true }, orderBy: [{ description: 'asc' }, { status: 'asc' }] }),
      await prisma.transaction.groupBy({ by: ['description'], _sum: { amount: true }, orderBy: { _sum: { amount: 'desc' } }, take: 3 }),
      await prisma.lease.findMany({ orderBy: { id: 'asc' }, include: { property: true, tenant: true } }),
    ])));
    const { getDatabaseUsageData } = await import('@/server/queries/dashboard-usage');
    const usage = async () => { await signIn('root', 'beta'); return (await getDatabaseUsageData()).current!.usedBytes; };
    const [before, usedBefore] = [await reports(), await usage()];
    await move('beta');
    registry.invalidateRegistry();
    expect(await reports()).toEqual(before);
    // Estimativa: conforme o plano da consulta, o PostgreSQL mede a mesma linha com 3 bytes a mais ou a menos.
    expect(Math.abs(await usage() / usedBefore - 1)).toBeLessThan(0.01);
    await move('gama');
    registry.invalidateRegistry();
    expect(await reports()).toEqual(before);
    expect((before[0] as unknown[]).length).toBe(42);
  }, 60_000);

  it('processo com o registro desatualizado não grava no lugar errado e se corrige', async () => {
    const { invalidateRegistry, locateCompanyDatabase } = registry;
    // Outro processo mudou a empresa agora; este ainda guarda a resposta anterior.
    await onCentral((client) => client.query(`UPDATE "CompanyDatabase" SET status = 'MIGRATING' WHERE company_id = 'gama'`));
    invalidateRegistry();
    expect(await locateCompanyDatabase('gama')).toBeNull();
    await onCentral((client) => client.query(`UPDATE "CompanyDatabase" SET status = 'ACTIVE' WHERE company_id = 'gama'`));

    const rename = () => as('gama', 'gil', () => prisma.property.update({ where: { id: 'gama-Property' }, data: { title: 'Sala 7' } }));
    await expect(rename()).rejects.toMatchObject({ statusCode: 503, message: expect.stringContaining('sendo movidos') });
    await rename();
    expect(await onOwn('gama', (own) => value(own, `SELECT title FROM "Property"`))).toBe('Sala 7');
    expect(await onCentral((client) => value(client, `SELECT title FROM "Property" WHERE id = 'gama-Property'`))).not.toBe('Sala 7');
  });

  it('a primeira leitura num processo novo aplica as migrations que faltam', async () => {
    await onOwn('gama', async (own) => {
      await own.query(`DROP TABLE "CompanyDatabase"; DROP FUNCTION nairim_guard_company_database CASCADE;
        DELETE FROM "_prisma_migrations" WHERE migration_name = '20261223000000_company_databases'`);
    });
    await prisma.$disconnect();
    expect(await runWithTenant('gama', () => prisma.property.count())).toBe(1);
    await onOwn('gama', async (own) => {
      expect(await pendingMigrations(own, await loadStructure())).toEqual([]);
      expect(await value(own, `SELECT to_regclass('"CompanyDatabase"')::text`)).toBe('"CompanyDatabase"');
    });
  });

  it('empresa nova já nasce com banco próprio, pronto para usar', async () => {
    const company = await as('alfa', 'root', () => companyUseCases.create.execute({ name: 'Delta', slug: 'Delta', db_quota_mb: 20, primary_color: '#000000' }));
    const row = (await onCentral((client) => client.query('SELECT database_name, status FROM "CompanyDatabase" WHERE company_id = $1', [company.id]))).rows[0];
    expect(row).toEqual({ database_name: expect.stringMatching(/_delta_[0-9a-f]{8}$/), status: 'ACTIVE' });
    database.delta = row.database_name;
    // O super administrador é de outra empresa e já entra gravando.
    const type = await as(company.id, 'root', () => prisma.propertyType.create({ data: { company_id: company.id, description: 'Galpão' } }));
    expect(await onOwn('delta', (own) => value(own, 'SELECT id FROM "PropertyType"'))).toBe(type.id);
    expect(await onCentral((client) => value(client, 'SELECT count(*)::int FROM "PropertyType" WHERE company_id = $1', [company.id]))).toBe(0);
    expect(await companyUseCases.getById.execute(company.id)).toMatchObject({ slug: 'delta', has_own_database: true });
  });

  it('cadastro que falha não deixa banco sem empresa nem empresa sem banco', async () => {
    const [databases, companies] = [await databaseCount(), await prisma.company.count()];
    await expect(companyUseCases.create.execute({ name: 'Repetida', slug: 'delta' })).rejects.toThrow('Já existe uma empresa');
    // Falha depois de o banco já ter sido criado.
    await expect(companyUseCases.create.execute({ name: 'x'.repeat(5), slug: 'epsilon', db_quota_mb: 'muito' as never })).rejects.toThrow();
    expect(await databaseCount()).toBe(databases);
    // Servidor sem permissão ou espaço para criar bancos.
    const url = state.env.DATABASE_URL;
    await onCentral((client) => client.query(`CREATE ROLE cdt_sem_criar LOGIN PASSWORD 'x' IN ROLE pg_read_all_data`));
    try {
      const limited = new URL(url); limited.username = 'cdt_sem_criar'; limited.password = 'x';
      state.env.DATABASE_URL = limited.toString();
      await expect(companyUseCases.create.execute({ name: 'Zeta', slug: 'zeta' })).rejects.toMatchObject({ statusCode: 503 });
    } finally {
      state.env.DATABASE_URL = url;
      await onCentral((client) => client.query('DROP ROLE cdt_sem_criar'));
    }
    expect(await databaseCount()).toBe(databases);
    expect(await prisma.company.count()).toBe(companies);
  });

  it('com a criação desligada, a empresa nova fica no banco central', async () => {
    state.env.COMPANY_DATABASES_ENABLED = false;
    try {
      const company = await companyUseCases.create.execute({ name: 'Eta', slug: 'eta' });
      expect(await companyUseCases.getById.execute(company.id)).toMatchObject({ has_own_database: false });
      expect(await runWithTenant('alfa', () => prisma.property.count())).toBe(1);
    } finally { state.env.COMPANY_DATABASES_ENABLED = true; }
  });

  it('backup exporta e restaura dados, marca e usuários de quem tem banco próprio', async () => {
    const { PrismaBackupRepository } = await import('@/infra/repositories/prisma-backup-repository');
    const backups = new PrismaBackupRepository();
    // O backup não cobre estes cadastros, e eles impedem a restauração (em qualquer banco).
    await onOwn('alfa', (own) => own.query('DELETE FROM "LeaseNotification"; DELETE FROM "LeaseExpiryReminder"; DELETE FROM "InvestmentTransaction"; DELETE FROM "InvestmentMonthBalance"; DELETE FROM "Investment"'));
    const backup = JSON.parse(JSON.stringify(await as('alfa', 'root', () => backups.exportCompany('alfa'))));
    expect(backup.data.users.map((user: { id: string }) => user.id).sort()).toEqual(['ana', 'novo', 'root']);
    expect(backup.data.properties).toHaveLength(1);

    await as('alfa', 'root', async () => {
      await prisma.transaction.deleteMany({});
      await prisma.property.update({ where: { id: 'alfa-Property' }, data: { title: 'estragado' } });
    });
    // Quem sumiu do central depois do backup volta, inclusive como autor dos registros.
    await onOwn('alfa', (own) => own.query(`DELETE FROM "Favorite" WHERE user_id = 'novo'; DELETE FROM "User" WHERE id = 'novo'`));
    await onCentral((client) => client.query(`DELETE FROM "User" WHERE id = 'novo'`));
    await as('alfa', 'root', () => backups.restoreCompany('alfa', backup));

    const again = JSON.parse(JSON.stringify(await as('alfa', 'root', () => backups.exportCompany('alfa'))));
    // A ordem no extrato e a data de alteração são refeitas pela própria restauração.
    const stable = (rows: unknown) => (rows as object[]).map((row) => ({ ...row, statement_order: null, updated_at: null }));
    for (const [table, rows] of Object.entries(backup.data)) if (table !== 'company') expect(stable(again.data[table]), table).toEqual(stable(rows));

    // Falha nos dados da empresa desfaz também o que já tinha ido para o central.
    const broken = structuredClone(backup);
    broken.data.users[0].name = 'não pode ficar';
    broken.data.repairs[0].property_id = 'inexistente';
    await expect(as('alfa', 'root', () => backups.restoreCompany('alfa', broken))).rejects.toThrow('imóveis de outra empresa');
    expect(await prisma.user.count({ where: { name: 'não pode ficar' } })).toBe(0);
    expect(await runWithTenant('alfa', () => prisma.transaction.count())).toBe(1);
  }, 60_000);

  it('importa cadastros entre empresas de bancos diferentes, e empresa importada ganha o seu banco', async () => {
    const { PrismaTableTransferRepository } = await import('@/infra/repositories/prisma-table-transfer-repository');
    const { getTransferTable } = await import('@/shared/data/table-transfer');
    const transfers = new PrismaTableTransferRepository();
    const json = <T>(data: T): T => JSON.parse(JSON.stringify(data, (_key, item) => (typeof item === 'bigint' ? item.toString() : item)));
    const copy = async (key: string) => {
      const table = getTransferTable(key)!;
      const file = json(await as('beta', 'root', () => transfers.export(table, 'beta')));
      return as('alfa', 'root', () => transfers.import(table, file, 'alfa', 'root', true));
    };
    expect(await copy('categories')).toEqual({ created: 2, updated: 0 });
    expect(await copy('categories')).toEqual({ created: 0, updated: 2 });
    expect(await runWithTenant('alfa', () => prisma.subcategory.count())).toBe(2);
    expect(await runWithTenant('beta', () => prisma.subcategory.count())).toBe(1);

    const users = getTransferTable('users')!;
    const file = json(await as('beta', 'root', () => transfers.export(users, 'beta')));
    expect(file.data.User.map((user) => user.id)).toEqual(['bia']);

    const companies = getTransferTable('companies')!;
    const list = json(await as('alfa', 'root', () => transfers.export(companies, 'alfa')));
    list.data.Company = [{ ...list.data.Company[0], id: '11111111-2222-4333-8444-555555555555', name: 'Importada', slug: 'importada' }];
    list.data.CompanyBranding = [];
    await as('alfa', 'root', () => transfers.import(companies, list, 'alfa', 'root', true));
    expect(await registry.locateCompanyDatabase('11111111-2222-4333-8444-555555555555')).toMatch(/_importada_11111111$/);
    const databases = await databaseCount();
    list.data.Company = [{ ...list.data.Company[0], id: '99999999-2222-4333-8444-555555555555', name: 'Conflito', slug: 'importada' }];
    await expect(as('alfa', 'root', () => transfers.import(companies, list, 'alfa', 'root', true))).rejects.toThrow('Importação cancelada');
    expect(await databaseCount()).toBe(databases);
  }, 60_000);

  it('duplica imóvel para empresa de outro banco, com autor e cadastros ligados', async () => {
    const { cloneProperties } = await import('@/server/services/property-clone');
    const session = { id: 'root', name: 'root', email: 'root@teste.local', role: 'SUPER_ADMIN', company_id: 'alfa', iat: 1, exp: 2 };
    const results = await as('alfa', 'root', () => cloneProperties(['alfa-Property'], ['alfa', 'beta'], session));
    expect(results.map((result) => [result.company, result.ok, result.error])).toEqual([['Alfa Ltda', true, undefined], ['beta', true, undefined]]);
    const copy = await runWithTenant('beta', () => prisma.property.findFirstOrThrow({
      where: { title: { endsWith: '(cópia)' } }, include: { owner: true, documents: true, values: true, addresses: { include: { address: true } } },
    }));
    expect(copy).toMatchObject({ company_id: 'beta', owner: { company_id: 'beta' }, documents: [{ company_id: 'beta', created_by: 'root' }], values: [{}], addresses: [{ address: {} }] });
    expect(await onOwn('beta', (own) => value(own, `SELECT user_name FROM "AuditLogOutbox" WHERE table_name = 'Property' AND record_id = $1`, [copy.id]))).toBe('root');
  });

  it('grupos, permissões e horários ficam no central mesmo dentro de quem tem banco próprio', async () => {
    const { userGroupUseCases } = await import('@/infra/factories/user-group-factory');
    const { prismaUserGroupPermissionsRepository: permissions } = await import('@/infra/repositories/prisma-user-group-permissions-repository');
    const { userUseCases } = await import('@/infra/factories/user-factory');
    await as('alfa', 'root', async () => {
      const group = await userGroupUseCases.create.execute({ description: 'Corretores' } as never);
      await permissions.upsertPermissions(group.id, [{ resource: 'properties', can_view: true, can_create: false, can_edit: false, can_delete: false, can_export: false }] as never);
      await prisma.user.update({ where: { id: 'ana' }, data: { user_group_id: group.id } });
      expect([...(await permissions.resolveForUser('ana'))!.get('properties')!]).toEqual(['view']);
      await userGroupUseCases.clone.execute(group.id, { description: 'Corretores 2' } as never);
      expect(await prisma.userGroup.count()).toBe(2);
      await userUseCases.setSchedule.execute('ana', [{ day_of_week: 1, start_time: '08:00', end_time: '18:00' }]);
    });
    const rows = (client: SqlClient) => client.query(`SELECT (SELECT count(*)::int FROM "UserGroup" WHERE company_id = 'alfa') AS groups,
      (SELECT count(*)::int FROM "UserAccessSchedule" WHERE company_id = 'alfa') AS schedules`).then((result) => result.rows[0]);
    expect(await onCentral(rows)).toEqual({ groups: 2, schedules: 1 });
    expect(await onOwn('alfa', rows)).toEqual({ groups: 0, schedules: 0 });
  });

  it('limpeza de logs espera as duas filas da empresa: a do banco dela e a do central', async () => {
    const { purgeLogsAction } = await import('@/server/actions/log-management');
    await signIn('root', 'alfa');
    const purge = () => purgeLogsAction({ token: '11111111-1111-4111-8111-111111111111', confirmation: 'EXCLUIR LOGS' });
    const clear = (client: SqlClient) => client.query(`DELETE FROM "AuditLogOutbox" WHERE company_id = 'alfa'`);
    const waiting = { ok: false, error: expect.stringContaining('aguardando transferência') };
    await onCentral(clear);
    expect(await purge()).toMatchObject(waiting);
    await onOwn('alfa', clear);
    await onCentral((client) => client.query(`UPDATE "User" SET name = 'Ana Maria' WHERE id = 'ana'`));
    expect(await purge()).toMatchObject(waiting);
    await onCentral(clear);
    expect(await purge()).toMatchObject({ ok: true, data: { deleted: 3 } });
  });

  it('exclusão de dados da empresa apaga só no banco dela', async () => {
    const { deleteCompanyData, previewCompanyDataDeletion } = await import('@/server/services/company-data-deletion');
    const { DELETION_GROUPS } = await import('@/shared/data/company-data-deletion');
    const groups = DELETION_GROUPS.map((group) => group.key);
    const others = () => runWithTenant('beta', () => prisma.transaction.count());
    const before = await others();
    const preview = await as('gama', 'gil', () => previewCompanyDataDeletion('gama', groups));
    expect(preview.blockers).toEqual([]);
    await as('gama', 'gil', () => deleteCompanyData('gama', groups));
    expect(await runWithTenant('gama', async () => [await prisma.transaction.count(), await prisma.property.count()])).toEqual([0, 0]);
    expect(await others()).toBe(before);
    expect(await prisma.user.count({ where: { company_id: 'gama' } })).toBe(1);
  }, 60_000);
});
