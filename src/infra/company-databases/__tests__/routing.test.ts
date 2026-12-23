import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtendedPrisma } from '@/infra/database/prisma';
import { runWithTenant } from '@/infra/database/tenant-context';
import { createCompanyClients } from '../clients';
import { planConsolidatedRead } from '../merge-reads';
import { configureRegistry, hasCompanyDatabases, invalidateRegistry, locateCompanyDatabase, type RegisteredDatabase } from '../registry';
import { createRoutedPrisma } from '../routed-prisma';

const active = (company_id: string, database_name: string): RegisteredDatabase => ({ company_id, database_name, status: 'ACTIVE' });

describe('leitura consolidada entre bancos', () => {
  const merge = (model: string, operation: string, args: object, ...parts: unknown[]) => planConsolidatedRead(model, operation, args as never).merge(parts);

  it('ordena como o PostgreSQL: nulo por último, enum na ordem declarada', () => {
    expect(merge('Transaction', 'findMany', { orderBy: [{ installment_number: 'asc' }, { id: 'desc' }] },
      [{ id: 'a', installment_number: 2 }, { id: 'b', installment_number: null }], [{ id: 'c', installment_number: 2 }, { id: 'd', installment_number: 1 }]))
      .toEqual([{ id: 'd', installment_number: 1 }, { id: 'c', installment_number: 2 }, { id: 'a', installment_number: 2 }, { id: 'b', installment_number: null }]);
    expect(merge('Transaction', 'findMany', { orderBy: { installment_number: 'desc' } }, [{ installment_number: 1 }], [{ installment_number: null }]))
      .toEqual([{ installment_number: null }, { installment_number: 1 }]);
    // RECEITA vem antes de DESPESA no banco; em ordem alfabética seria o contrário.
    expect(merge('Category', 'findMany', { orderBy: { type: 'asc' } }, [{ type: 'EXPENSE' }], [{ type: 'INCOME' }])).toEqual([{ type: 'INCOME' }, { type: 'EXPENSE' }]);
  });

  it('pagina o conjunto, não cada banco, e devolve só as colunas pedidas', () => {
    const plan = planConsolidatedRead('Property', 'findMany', { orderBy: { title: 'asc' }, skip: 1, take: 2, select: { id: true } });
    expect(plan.args).toMatchObject({ skip: undefined, take: 3, select: { id: true, title: true } });
    expect(plan.merge([[{ id: 1, title: 'a' }, { id: 3, title: 'c' }], [{ id: 2, title: 'b' }, { id: 4, title: 'd' }]])).toEqual([{ id: 2 }, { id: 3 }]);
  });

  it('soma agregados e grupos, inclusive quando um banco não tem nada', () => {
    expect(merge('Transaction', 'aggregate', {}, { _sum: { amount: null }, _min: { event_date: null }, _count: { _all: 0 } }, { _sum: { amount: 5 }, _min: { event_date: 3 }, _count: { _all: 2 } }))
      .toEqual({ _sum: { amount: 5 }, _min: { event_date: 3 }, _count: { _all: 2 } });
    expect(merge('Transaction', 'groupBy', { by: ['status'], orderBy: { _sum: { amount: 'desc' } } },
      [{ status: 'PENDING', _sum: { amount: 1 } }, { status: 'COMPLETED', _sum: { amount: 4 } }], [{ status: 'PENDING', _sum: { amount: 9 } }]))
      .toEqual([{ status: 'PENDING', _sum: { amount: 10 } }, { status: 'COMPLETED', _sum: { amount: 4 } }]);
    expect(merge('Transaction', 'count', {}, 2, 3)).toBe(5);
    expect(merge('Transaction', 'findFirst', { orderBy: { amount: 'desc' } }, { amount: 1 }, null)).toEqual({ amount: 1 });
  });

  it.each([
    ['groupBy', { by: ['status'], _avg: { amount: true } }], ['aggregate', { _avg: { amount: true } }],
    ['findMany', { cursor: { id: 'x' } }], ['findMany', { orderBy: { category: { name: 'asc' } } }], ['count', { take: 3 }],
  ])('recusa %s %j em vez de devolver número errado', (operation, args) => {
    expect(() => planConsolidatedRead('Transaction', operation, args as never)).toThrow('não suporta');
  });
});

describe('registro de bancos', () => {
  beforeEach(() => invalidateRegistry());

  it('só conta quem terminou a mudança', async () => {
    configureRegistry(async () => [active('a', 'db_a'), { company_id: 'b', database_name: 'db_b', status: 'MIGRATING' }]);
    expect(await Promise.all(['a', 'b', 'c'].map(locateCompanyDatabase))).toEqual(['db_a', null, null]);
    expect(await hasCompanyDatabases()).toBe(true);
  });

  it('sem a migration instalada, tudo segue no banco central; outra falha não é escondida', async () => {
    configureRegistry(async () => { throw Object.assign(new Error('table does not exist'), { code: 'P2021' }); });
    expect(await locateCompanyDatabase('a')).toBeNull();
    invalidateRegistry();
    configureRegistry(async () => { throw new Error('banco fora do ar'); });
    await expect(locateCompanyDatabase('a')).rejects.toThrow('fora do ar');
  });

  it('descarta uma leitura que começou antes da mudança', async () => {
    let answer = [] as RegisteredDatabase[];
    let release = () => {};
    const loader = vi.fn(async () => { const seen = answer; if (loader.mock.calls.length === 1) await new Promise<void>((resolve) => { release = resolve; }); return seen; });
    configureRegistry(loader);
    const pending = locateCompanyDatabase('a');
    await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
    answer = [active('a', 'db_a')];
    invalidateRegistry();
    release();
    expect(await pending).toBe('db_a');
  });
});

describe('conexões por banco de empresa', () => {
  const fake = (name: string, closed: string[]) => ({ name, $disconnect: async () => { closed.push(name); } }) as unknown as ExtendedPrisma;

  it('reaproveita, limita a quantidade aberta e nunca fecha quem está em uso', async () => {
    const [opened, closed]: string[][] = [[], []];
    const clients = createCompanyClients({ create: (name) => { opened.push(name); return fake(name, closed); } });
    let finish = () => {};
    const busy = clients.use('ocupado', () => new Promise<void>((resolve) => { finish = resolve; }));
    for (let i = 0; i < 35; i += 1) await clients.use(`db_${i}`, async () => {});
    await clients.use('db_34', async () => {});
    expect(opened).toHaveLength(36);
    expect(closed).toEqual(['db_0', 'db_1', 'db_2', 'db_3', 'db_4', 'db_5']);
    finish();
    await busy;
    await clients.closeAll();
    expect(closed).toHaveLength(36);
  });

  it('prepara uma vez por banco e tenta de novo se a preparação falhar', async () => {
    const prepare = vi.fn(async () => {}).mockRejectedValueOnce(new Error('sem conexão'));
    const clients = createCompanyClients({ create: (name) => fake(name, []), prepare });
    await expect(clients.use('db', async () => 1)).rejects.toThrow('sem conexão');
    expect(await Promise.all([clients.use('db', async () => 2), clients.use('db', async () => 3)])).toEqual([2, 3]);
    expect(prepare).toHaveBeenCalledTimes(2);
  });
});

describe('escolha do banco', () => {
  it('avisa, uma vez, quando falta a empresa no contexto', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const delegate = { findMany: async () => ['central'], count: async () => 1 };
    const own = { property: { findMany: async () => ['próprio'] } };
    const prisma = createRoutedPrisma({
      central: { property: delegate, user: delegate } as unknown as ExtendedPrisma,
      clients: { use: (_name, work) => work(own as unknown as ExtendedPrisma), close: async () => {}, closeAll: async () => {} },
    });
    configureRegistry(async () => [active('a', 'db_a')]);
    invalidateRegistry();
    expect(await runWithTenant('a', () => prisma.property.findMany())).toEqual(['próprio']);
    expect(await runWithTenant('b', () => prisma.property.findMany())).toEqual(['central']);
    expect(await prisma.user.findMany()).toEqual(['central']);
    expect(warn).not.toHaveBeenCalled();
    await prisma.property.findMany();
    await prisma.property.findMany();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('property.findMany sem empresa no contexto');
    warn.mockRestore();
  });
});
