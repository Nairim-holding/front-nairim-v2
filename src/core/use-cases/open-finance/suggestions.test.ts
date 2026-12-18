import { expect, it, vi } from 'vitest';
import { canReconcile, guessInstitution, sameBank } from '@/core/entities/open-finance-reconciliation';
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

it('sugere a categoria pela subcategoria mesmo no plural e sem histórico', async () => {
  const fees = {
    categories: [{ id: 'fixed', name: 'Despesas Fixas' }, { id: 'variable', name: 'Despesas Variáveis' }],
    subcategories: [
      { id: 'fees', name: 'Tarifas Bancárias', category_id: 'fixed' },
      { id: 'rent', name: 'Aluguéis', category_id: 'variable' },
    ],
    centers: [], suppliers: [],
  };
  const result = await suggest({ ...movement, description: 'Tarifa Pix Enviado Tar. agrupadas - ocorrencia 16/12/2026', amount: -1 },
    [], fees, [], async () => null);
  expect(result.classification).toMatchObject({ category_id: 'fixed', subcategory_id: 'fees' });
});

it('reaproveita o histórico quando a descrição do banco traz sufixos diferentes', async () => {
  const previous = { ...fields, description: 'Tarifa Pix Enviado' };
  const result = await suggest({ ...movement, description: 'Tarifa Pix Enviado Tar. agrupadas - ocorrencia 16/12/2026' },
    [], catalog, [previous], async () => null);
  expect(result.classification.category_id).toBe('expense');
});

it('identifica a instituição pelo nome do banco, pela sigla ou pelos lançamentos', () => {
  const list = [{ id: 'bb', name: 'BB' }, { id: 'itau', name: 'Itaú' }];
  expect(sameBank('Banco do Brasil Empresas', 'BB')).toBe(true);
  expect(sameBank('Banco do Brasil Empresas', 'Banco do Brasil - Conta 123')).toBe(true);
  expect(sameBank('Itaú Empresas', 'Itaú Unibanco')).toBe(true);
  expect(sameBank('Banco Inter', 'Banco do Brasil')).toBe(false);
  expect(guessInstitution('Banco do Brasil Empresas', list, [])).toBe('bb');
  const match = (institutionId: string) => ({ matches: [{ id: 'x', institutionId, description: '', date: '2026-12-01', status: 'COMPLETED' as const }] });
  expect(guessInstitution('Nu Pagamentos', list, [match('itau'), match('itau'), match('bb')])).toBe('itau');
  expect(guessInstitution('Nu Pagamentos', list, [])).toBe('');
  expect(guessInstitution('Banco do Brasil Empresas', list, [], 'itau')).toBe('itau');
  expect(guessInstitution('Banco do Brasil Empresas', list, [], 'removida')).toBe('bb');
});

it('rejeita movimento em outra moeda, zerado ou sem precisão de centavos', () => {
  expect(canReconcile(movement)).toBe(true);
  expect(canReconcile({ ...movement, currency: 'USD' })).toBe(false);
  expect(canReconcile({ ...movement, amount: 0 })).toBe(false);
  expect(canReconcile({ ...movement, amount: 1.001 })).toBe(false);
});
