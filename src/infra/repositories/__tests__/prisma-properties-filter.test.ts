import { describe, expect, it, vi } from 'vitest';
import { PrismaPropertiesRepository } from '@/infra/repositories/prisma-properties-repository';

const findMany = vi.hoisted(() => vi.fn());
vi.mock('@/infra/database/prisma', () => ({ default: { property: { findMany } } }));
vi.mock('@/infra/repositories/property-occupancy', () => ({ releaseExpiredProperties: vi.fn() }));

describe('filtros de imóveis', () => {
  it('filtra o status mais recente antes de contar e paginar, incluindo imóveis sem histórico como disponíveis', async () => {
    findMany.mockResolvedValue([
      { title: 'A', values: [{ status: 'SOLD' }, { status: 'AVAILABLE' }] },
      { title: 'B', values: [{ status: 'OCCUPIED' }] },
      { title: 'C', values: [{ status: 'AVAILABLE' }] },
      { title: 'D', values: [] },
    ]);
    const repo = new PrismaPropertiesRepository();
    const params = { limit: 2, page: 1, sortOptions: { title: 'asc' }, includeInactive: false };
    const result = await repo.list({ ...params, filters: {
      status: ['AVAILABLE', 'OCCUPIED'], owner_id: ['a', 'b'], bedrooms: ['2', '3'],
      furnished: ['false'], city: ['Rio', 'Recife'], title: 'casa',
    } });
    expect(findMany.mock.calls[0][0].where).toMatchObject({ deleted_at: null, AND: [{
      owner_id: { in: ['a', 'b'] }, bedrooms: { in: [2, 3] }, furnished: false,
      addresses: { some: { address: { city: { in: ['Rio', 'Recife'] } } } }, title: { contains: 'casa' },
    }] });
    expect(result).toMatchObject({ count: 3, totalPages: 2, data: [{ title: 'B' }, { title: 'C' }] });
    expect(await repo.list({ ...params, filters: { status: 'SOLD' } })).toMatchObject({ count: 1, data: [{ title: 'A' }] });
  });
});
