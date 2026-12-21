import { expect, it, vi } from 'vitest';
import { currentMonthPeriod, type LeaseGroupMatch } from '@/core/entities/open-finance-reconciliation';
import type { ReconciliationRepository } from '@/core/repositories/open-finance-reconciliation-repository';
import { ReconcileStatement } from '@/core/use-cases/open-finance/reconciliation';

const period = { start: '2026-12-01', end: '2026-12-18' };
const credit = { id: '6f3c1f6e-0000-4000-8000-000000000001', description: 'TED recebida', date: '2026-12-10', amount: 19034.79, currency: 'BRL' };
const group: LeaseGroupMatch = {
  leaseId: 'lease', institutionId: 'bb', property: 'Av. Rafael Paes de Barros', tenant: 'Inquilino', dueDate: '2026-12-10',
  gross: 22249.89, iptu: 0, condominium: 0, withholding: 2102.61, commission: 1112.49, net: 19034.79, pending: 1,
  rentTransactionId: 'rent', pendingIds: ['commission'], transactionIds: ['rent', 'commission'],
};

function setup(groups: LeaseGroupMatch[] = [group], state: { linked?: Map<string, string>; ignored?: Set<string> } = {}) {
  const repository = {
    institutions: vi.fn().mockResolvedValue([{ id: 'bb', name: 'BB' }]),
    find: vi.fn().mockResolvedValue({ linked: state.linked ?? new Map(), ignored: state.ignored ?? new Set(), candidates: [] }),
    catalog: vi.fn().mockResolvedValue({ categories: [], subcategories: [], centers: [], suppliers: [] }),
    history: vi.fn().mockResolvedValue([]),
    link: vi.fn(),
    leaseGroups: vi.fn().mockResolvedValue(groups),
    linkLease: vi.fn(),
    setIgnored: vi.fn(),
  } satisfies ReconciliationRepository;
  const bank = { getStatement: vi.fn().mockResolvedValue({ status: 'ready', bankName: 'Banco do Brasil', movements: [credit], nextCursor: null }) };
  const useCase = new ReconcileStatement(bank as never, repository, { execute: vi.fn() } as never);
  return { repository, useCase };
}

const access = () => true;
const ref = { period, movementId: credit.id, institutionId: 'bb', amount: credit.amount, date: credit.date };

it('mostra no extrato o repasse de locação cujo líquido bate com o crédito, sem expor IDs', async () => {
  const { useCase } = setup([group, { ...group, leaseId: 'other', net: 500 }]);
  const page = await useCase.statement('company', period, access);
  expect(page.status === 'ready' && page.movements[0].leases).toEqual([expect.objectContaining({ leaseId: 'lease', net: 19034.79 })]);
  expect(JSON.stringify(page)).not.toMatch(/rentTransactionId|pendingIds/);
});

it('revisa e confirma o repasse recalculando o grupo no servidor', async () => {
  const { useCase, repository } = setup();
  const review = await useCase.review('company', ref, access, async () => null);
  expect(review.leases).toHaveLength(1);
  const saved = await useCase.confirm('company', ref, access, { kind: 'lease', leaseId: 'lease' });
  expect(repository.leaseGroups).toHaveBeenLastCalledWith('company', '2026-12-10', 'bb');
  expect(repository.linkLease).toHaveBeenCalledWith('company', credit, group);
  expect(saved.id).toBe('rent');
  await expect(useCase.confirm('company', ref, access, { kind: 'lease', leaseId: 'forjado' })).rejects.toThrow(/mudou/);
});

it('abre o extrato no mês corrente inteiro', () => {
  expect(currentMonthPeriod(new Date(2026, 11, 19))).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  expect(currentMonthPeriod(new Date(2028, 1, 10))).toEqual({ start: '2028-02-01', end: '2028-02-29' });
});

it('marca o movimento como ignorado só se ele está no extrato e não foi vinculado', async () => {
  const { useCase, repository } = setup();
  const movementRef = { period: ref.period, movementId: ref.movementId, amount: ref.amount, date: ref.date };
  await expect(useCase.ignore('company', movementRef, true)).resolves.toEqual({ ignored: true });
  expect(repository.setIgnored).toHaveBeenCalledWith('company', credit.id, true);
  await expect(useCase.ignore('company', { ...movementRef, amount: 1 }, true)).rejects.toThrow(/indisponível/);

  const linked = setup([group], { linked: new Map([[credit.id, 'Aluguel']]) });
  await expect(linked.useCase.ignore('company', movementRef, true)).rejects.toThrow(/vinculado/);
  expect(linked.repository.setIgnored).not.toHaveBeenCalled();
  // Desfazer não depende do banco: só tira a marca.
  await expect(linked.useCase.ignore('company', movementRef, false)).resolves.toEqual({ ignored: false });
});

it('movimento ignorado sai da busca de repasse e não pode ser lançado até desfazer', async () => {
  const { useCase, repository } = setup([group], { ignored: new Set([credit.id]) });
  const page = await useCase.statement('company', period, access);
  expect(page.status === 'ready' && page.movements[0]).toMatchObject({ ignored: true, leases: [] });
  expect(repository.leaseGroups).not.toHaveBeenCalled();
  await expect(useCase.review('company', ref, access, async () => null)).rejects.toThrow(/ignorado/);
});

it('ignora repasse com líquido diferente do crédito', async () => {
  const { useCase } = setup([{ ...group, net: 19034.19 }]);
  const page = await useCase.statement('company', period, access);
  expect(page.status === 'ready' && page.movements[0].leases).toEqual([]);
});
