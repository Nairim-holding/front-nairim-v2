import { describe, expect, it, vi } from 'vitest';
import { runWithTenant } from '@/infra/database/tenant-context';
const find = vi.hoisted(() => vi.fn());
vi.mock('@/infra/database/prisma', () => ({ default: { property: { findMany: find } } }));
vi.mock('../property-occupancy', () => ({ releaseExpiredProperties: vi.fn() }));
import { PrismaPropertiesRepository } from '../prisma-properties-repository';

describe('property availability sorting', () => {
  it('sorts the latest status before slicing the page in both directions', async () => {
    find.mockResolvedValue(['SOLD', 'OCCUPIED', 'AVAILABLE'].map((status, i) => ({
      id: String(i), title: status, values: [{ status }], documents: [],
    })));
    const repo = new PrismaPropertiesRepository();
    const params = { page: 1, limit: 2, filters: {}, includeInactive: false, sortOptions: { 'values.status': 'asc' } };
    const first = await repo.list(params);
    expect(first.data.map(row => row.title)).toEqual(['AVAILABLE', 'OCCUPIED']);
    expect(first.count).toBe(3);
    const reversed = await repo.list({ ...params, sortOptions: { 'values.status': 'desc' } });
    expect(reversed.data.map(row => row.title)).toEqual(['SOLD', 'OCCUPIED']);
  });
});

describe('property financial columns', () => {
  it.each([
    'category',
    'subcategory',
    'center',
    'debit_center',
    'iptu_refund_category',
    'iptu_refund_subcategory',
  ])('loads %s in the company scope and sorts by its name before pagination', async (relation) => {
    find.mockResolvedValue([
      { id: '1', [relation]: { name: 'Zeta' } },
      { id: '2', [relation]: null },
      { id: '3', [relation]: { name: 'Alfa' } },
    ]);
    const repo = new PrismaPropertiesRepository();
    const result = await runWithTenant('company-1', () => repo.list({
      page: 1,
      limit: 2,
      filters: {},
      includeInactive: false,
      sortOptions: { [`${relation}.name`]: 'desc' },
    }));

    expect(find).toHaveBeenLastCalledWith(expect.objectContaining({
      include: expect.objectContaining({
        [relation]: expect.objectContaining({
          select: expect.objectContaining({ name: true }),
          where: { company_id: 'company-1' },
        }),
      }),
    }));
    expect(result.data.map(row => row.id)).toEqual(['1', '3']);
    expect(result.count).toBe(3);
  });
});
