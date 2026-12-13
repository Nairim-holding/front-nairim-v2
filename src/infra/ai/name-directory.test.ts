import { describe, expect, it, vi } from 'vitest';
import { loadNameDirectory } from './name-directory';

function fakeDb() {
  const find = (rows: unknown[]) => ({ findMany: vi.fn(async () => rows) });
  return {
    tenant: find([{ id: 't1', name: 'Fulano' }]),
    owner: find([{ id: 'o1', name: 'Beltrano' }]),
    supplier: find([{ id: 's1', legal_name: 'Elétrica Raio Ltda', trade_name: 'Elétrica Raio' }]),
    agency: find([{ id: 'a1', legal_name: 'Central Ltda', trade_name: 'Central' }]),
    property: find([{ id: 'p1', title: 'Casa Jacarandá' }]),
  };
}

describe('diretório de nomes do assistente', () => {
  it('lista só os módulos que o usuário pode ver, sempre filtrando pela empresa', async () => {
    const db = fakeDb();
    const entries = await loadNameDirectory(db as never, 'empresa-1', (resource) => resource === 'tenants' || resource === 'properties');
    expect(entries).toEqual([
      { entityType: 'tenant', entityId: 't1', label: 'Fulano' },
      { entityType: 'property', entityId: 'p1', label: 'Casa Jacarandá' },
    ]);
    expect(db.owner.findMany).not.toHaveBeenCalled();
    expect(db.supplier.findMany).not.toHaveBeenCalled();
    expect(db.tenant.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { company_id: 'empresa-1', deleted_at: null } }));
  });

  it('inclui nome fantasia e razão social de fornecedor e imobiliária', async () => {
    const entries = await loadNameDirectory(fakeDb() as never, 'empresa-1', () => true);
    expect(entries.filter((entry) => entry.entityType === 'supplier').map((entry) => entry.label)).toEqual(['Elétrica Raio', 'Elétrica Raio Ltda']);
    expect(entries.filter((entry) => entry.entityType === 'agency').map((entry) => entry.label)).toEqual(['Central', 'Central Ltda']);
  });

  it('sem nenhuma permissão devolve lista vazia', async () => {
    expect(await loadNameDirectory(fakeDb() as never, 'empresa-1', () => false)).toEqual([]);
  });
});
