import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runWithTenant } from '@/infra/database/tenant-context';
import { PrismaLeasesRepository } from '@/infra/repositories/prisma-leases-repository';

const leaseDb = vi.hoisted(() => ({ findMany: vi.fn(), aggregate: vi.fn() }));
vi.mock('@/infra/database/prisma', () => ({ default: { lease: leaseDb } }));

const repository = new PrismaLeasesRepository();
const amounts = {
  rent_amount: 3000.35,
  condo_fee: 0,
  property_tax: 0,
  extra_charges: 0,
  discount_amount: 0,
  commission_amount: 85.01,
};

beforeEach(() => vi.resetAllMocks());

describe('totais da grade de locações', () => {
  it('agrega o mesmo filtro da página e carrega vínculos opcionais da empresa', async () => {
    leaseDb.findMany.mockResolvedValue([]);
    leaseDb.aggregate.mockResolvedValue({ _count: 3, _sum: { ...amounts, condo_fee: null } });

    const result = await runWithTenant('empresa-a', () => repository.list({
      filters: { contract_number: '2026' },
      limit: 2,
      page: 2,
      sortOptions: {},
    }));

    expect(result).toMatchObject({ totals: amounts, count: 3, totalPages: 2 });
    expect(leaseDb.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 2,
      take: 2,
      include: expect.objectContaining({
        agency: expect.objectContaining({ where: { company_id: 'empresa-a' } }),
        property: { select: expect.objectContaining({
          category: { where: { company_id: 'empresa-a' }, select: { name: true } },
        }) },
      }),
    }));
    expect(leaseDb.aggregate).toHaveBeenCalledWith(expect.objectContaining({
      where: leaseDb.findMany.mock.calls[0][0].where,
      _count: true,
    }));
  });

  it('soma antes da paginação e respeita a busca e a comissão contratual', async () => {
    leaseDb.findMany.mockResolvedValue([
      { contract_number: 'Sul 01', rent_amount: 1000.12, commission_amount: 85.01 },
      { contract_number: 'Sul 02', rent_amount: 2000.23, agency_commission: 0 },
      { contract_number: 'Norte 01', rent_amount: 5000 },
    ]);

    const result = await repository.list({
      filters: {},
      search: 'Sul',
      sortOptions: { agency_commission_percentage: 'desc' },
      limit: 1,
      page: 1,
    });

    expect(result).toMatchObject({ totals: amounts, count: 2, totalPages: 2 });
    expect(result.data).toMatchObject([{ contract_number: 'Sul 01', agency_commission_percentage: 8.5 }]);
    expect(leaseDb.aggregate).not.toHaveBeenCalled();
  });
});
