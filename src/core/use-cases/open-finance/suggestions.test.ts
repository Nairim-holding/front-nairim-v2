import { expect, it, vi } from 'vitest';
import { canReconcile } from '@/core/entities/open-finance-reconciliation';
import { suggest, validClassification } from '@/core/use-cases/open-finance/suggestions';

const movement = { id: 'm', description: 'PIX enviado Oficina Exemplo 12345', date: '2026-12-05', amount: -124.67, currency: 'BRL' };
const catalog = {
  categories: [{ id: 'expense', name: 'Manutenção' }, { id: 'tax', name: 'Impostos' }],
  subcategories: [{ id: 'repair', name: 'Reparos', category_id: 'expense' }],
  centers: [{ id: 'center', name: 'Centro' }],
  suppliers: [{ id: 'supplier', name: 'Oficina Exemplo' }],
};
const fields = { category_id: 'expense', subcategory_id: 'repair', center_id: 'center', supplier_id: 'supplier' };

it('reutiliza o histórico sem IA e só mantém opções permitidas da categoria', async () => {
  const previous = { ...fields, description: 'Oficina Exemplo 2025' };
  const local = vi.fn().mockResolvedValue(null);
  const result = await suggest(movement, [], catalog, [previous], local);
  expect(result.classification).toEqual(fields);
  expect(JSON.stringify(local.mock.calls)).not.toMatch(/Oficina|Exemplo|12345|supplier|center/i);
  const restricted = await suggest(movement, [], { ...catalog, suppliers: [], centers: [] }, [previous], local);
  expect(restricted.classification).toEqual({ ...fields, supplier_id: null, center_id: null });
  expect(validClassification({ ...fields, category_id: 'tax' }, catalog)).toBe(false);
});

it('não atribui categoria para PIX genérico e não confia em índices inventados', async () => {
  const result = await suggest({ ...movement, description: 'PIX enviado' }, [], catalog, [],
    async () => ({ candidato: 99, categoria: 74 }));
  expect(result.suggestedId).toBeNull();
  expect(result.classification.category_id).toBe('');
});

it('rejeita movimento em outra moeda, zerado ou sem precisão de centavos', () => {
  expect(canReconcile(movement)).toBe(true);
  expect(canReconcile({ ...movement, currency: 'USD' })).toBe(false);
  expect(canReconcile({ ...movement, amount: 0 })).toBe(false);
  expect(canReconcile({ ...movement, amount: 1.001 })).toBe(false);
});
