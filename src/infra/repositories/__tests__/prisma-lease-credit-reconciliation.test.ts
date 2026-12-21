import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ leases: vi.fn(), holidays: vi.fn(), transactions: vi.fn(), update: vi.fn() }));
vi.mock('@/infra/database/prisma', () => ({ default: {
  lease: { findMany: mocks.leases }, holiday: { findMany: mocks.holidays },
  transaction: { findMany: mocks.transactions, updateMany: mocks.update },
} }));
import { PrismaLeaseCreditReconciliationRepository } from '../prisma-lease-credit-reconciliation-repository';

const input = { credit_date: '2026-06-22', credited_amount: 1000, financial_institution_id: 'bank', agency_ids: ['agency'] };
const lease = () => ({ id: 'lease', property_id: 'property', contract_number: 'lease', canceled_at: null, start_date: new Date('2025-01-01'), end_date: new Date('2026-06-01'), rent_due_day: 5, tax_due_day: 20, condo_due_day: null, rent_amount: 1000, commission_amount: 100, agency_commission: 10, agency: null, tenant: { name: 'Inquilino' }, property: { title: 'Imóvel', income_tax_withholding: false, agency: { trade_name: 'Imobiliária' }, addresses: [{ address: { city: 'Garça', state: 'SP' } }] } });
const transaction = (id: string, description: string, amount: number, date = '2026-06-20') => ({ id, lease_id: 'lease', description, amount, effective_date: new Date(`${date}T00:00:00Z`) });

describe('busca de imóveis por crédito de locação', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.leases.mockResolvedValue([lease()]);
    mocks.holidays.mockResolvedValue([]);
    mocks.transactions.mockResolvedValue([transaction('rent', 'Aluguel do imóvel', 1000), transaction('commission', 'Comissão', 100), transaction('iptu', 'Restituição IPTU', 100)]);
    mocks.update.mockResolvedValue({ count: 3 });
  });
  it('usa o vencimento real da parcela, mesmo diferente do contrato ou no último mês', async () => {
    const result = await new PrismaLeaseCreditReconciliationRepository().search('company', input);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ rent_due_date: '2026-06-20', net_amount: 1000, amount_matches: true, agency_name: 'Imobiliária', pending_transaction_ids: ['rent', 'commission', 'iptu'] });
    expect(mocks.leases.mock.calls[0][0].where).not.toHaveProperty('financial_institution_id');
    expect(mocks.transactions.mock.calls[0][0].where).toMatchObject({ company_id: 'company', financial_institution_id: 'bank', status: 'PENDING', deleted_at: null });
  });
  it('encontra repasse após feriado estadual ou móvel automático', async () => {
    mocks.transactions.mockResolvedValue([transaction('rent', 'Aluguel', 1100, '2026-07-09')]);
    expect(await new PrismaLeaseCreditReconciliationRepository().search('company', { ...input, credit_date: '2026-07-10' })).toHaveLength(1);
    mocks.transactions.mockResolvedValue([transaction('rent', 'Aluguel', 1100, '2026-04-03')]);
    expect(await new PrismaLeaseCreditReconciliationRepository().search('company', { ...input, credit_date: '2026-04-06' })).toHaveLength(1);
  });
  it('reconhece o crédito de segunda-feira dos lançamentos de domingo', async () => {
    mocks.transactions.mockResolvedValue([
      transaction('rent', 'Aluguel - Contrato 3793/26', 1000, '2026-09-20'),
      transaction('commission', 'Comissão - Contrato 3793/26', 70, '2026-09-20'),
      transaction('iptu', 'Restituição IPTU - Contrato 3793/26', 45.63, '2026-09-20'),
    ]);
    const candidates = await new PrismaLeaseCreditReconciliationRepository().search('company', {
      ...input, credit_date: '2026-09-21', credited_amount: 975.63,
    });
    expect(candidates[0]).toMatchObject({
      rent_due_date: '2026-09-20', net_amount: 975.63, amount_matches: true,
      pending_transaction_ids: ['rent', 'commission', 'iptu'],
    });
  });
  it('não inclui lançamentos de outro vencimento nem despesas avulsas', async () => {
    mocks.transactions.mockResolvedValue([transaction('rent', 'Aluguel', 1000), transaction('old', 'Aluguel', 1000, '2026-06-19'), transaction('other', 'Manutenção', 200)]);
    const result = await new PrismaLeaseCreditReconciliationRepository().search('company', input);
    expect(result[0].pending_transaction_ids).toEqual(['rent']);
  });
  it('revalida a pesquisa antes de concluir e restringe a atualização à empresa e banco', async () => {
    const repo = new PrismaLeaseCreditReconciliationRepository();
    await repo.complete('company', { ...input, lease_id: 'lease' });
    expect(mocks.update.mock.calls[0][0].where).toMatchObject({ company_id: 'company', financial_institution_id: 'bank', status: 'PENDING', id: { in: ['rent', 'commission', 'iptu'] } });
    mocks.transactions.mockResolvedValue([]);
    expect((await repo.complete('company', { ...input, lease_id: 'lease' })).updated_transactions).toBe(0);
    expect(mocks.update).toHaveBeenCalledOnce();
  });

  it('inclui IPTU avulso da conta associado ao mesmo imóvel e altera a data de todos ao concluir', async () => {
    mocks.leases.mockResolvedValue([
      { ...lease(), id: 'current', contract_number: '4843/26', end_date: new Date('2027-07-04') },
      { ...lease(), id: 'previous', contract_number: '4573/25', end_date: new Date('2026-07-04') },
    ]);
    mocks.transactions.mockResolvedValue([
      { ...transaction('rent', 'Aluguel do imóvel - Contrato 4843/26', 1030, '2026-09-25'), lease_id: 'current' },
      { ...transaction('commission', 'Comissão - Contrato 4843/26', 72.10, '2026-09-25'), lease_id: 'current' },
      { ...transaction('iptu', 'Restituição IPTU - Contrato 4573/25 - Receita 6/9', 58.91, '2026-09-25'), lease_id: null },
    ]);
    const search = { ...input, credit_date: '2026-09-25', credited_amount: 1016.81 };
    const repo = new PrismaLeaseCreditReconciliationRepository();
    const candidates = await repo.search('company', search);
    expect(candidates.find((candidate) => candidate.lease_id === 'current')).toMatchObject({
      property_tax_refund: 58.91, net_amount: 1016.81, amount_matches: true,
      pending_transaction_ids: ['rent', 'commission', 'iptu'],
    });
    expect(mocks.transactions.mock.calls[0][0].where.OR).toContainEqual({ lease_id: null });

    await repo.complete('company', { ...search, lease_id: 'current' });
    expect(mocks.update.mock.calls[0][0]).toMatchObject({
      where: { company_id: 'company', financial_institution_id: 'bank', id: { in: ['rent', 'commission', 'iptu'] } },
      data: { status: 'COMPLETED', effective_date: new Date('2026-09-25T00:00:00Z') },
    });
    expect(mocks.update.mock.calls[0][0].where).not.toHaveProperty('lease_id');
  });
});

it('inclui o condomínio no valor do repasse e na quitação dos lançamentos', async () => {
  vi.resetAllMocks();mocks.leases.mockResolvedValue([lease()]);mocks.holidays.mockResolvedValue([]);
  mocks.transactions.mockResolvedValue([transaction('rent','Aluguel',1000),transaction('commission','Comissão',100),transaction('iptu','Restituição IPTU',100),transaction('condo','Condomínio 1/12 - Contrato lease',150)]);
  mocks.update.mockResolvedValue({count:4});const repo=new PrismaLeaseCreditReconciliationRepository();const search={...input,credited_amount:1150};
  const candidates=await repo.search('company',search);
  expect(candidates[0]).toMatchObject({gross_amount:1000,condominium_income:150,net_amount:1150,amount_matches:true,pending_transaction_ids:['rent','commission','iptu','condo']});
  expect(await repo.complete('company',{...search,lease_id:'lease'})).toMatchObject({updated_transactions:4});
  expect(mocks.update.mock.calls[0][0].where.id.in).toContain('condo');
});

it('agrupa o repasse do extrato por conta, inclusive com lançamentos já concluídos', async () => {
  vi.resetAllMocks();
  const withholding = lease();
  withholding.property.income_tax_withholding = true;
  mocks.leases.mockResolvedValue([withholding]);
  mocks.holidays.mockResolvedValue([]);
  const row = (id: string, description: string, amount: number, bank: string, status: string) => ({
    ...transaction(id, description, amount, '2026-12-10'), financial_institution_id: bank, status,
  });
  mocks.transactions.mockResolvedValue([
    row('rent', 'Aluguel - Av. Rafael Paes de Barros', 22249.89, 'bb', 'COMPLETED'),
    row('commission', 'Comissão - Av. Rafael Paes de Barros', 1112.49, 'bb', 'PENDING'),
    row('other-bank', 'Aluguel - Av. Rafael Paes de Barros', 500, 'itau', 'PENDING'),
  ]);
  const result = await new PrismaLeaseCreditReconciliationRepository().search('company',
    { credit_date: '2026-12-10', credited_amount: 0, financial_institution_id: '', agency_ids: [] },
    { allAgencies: true, includeCompleted: true });
  expect(mocks.leases.mock.calls[0][0].where).not.toHaveProperty('OR');
  expect(mocks.transactions.mock.calls[0][0].where).toMatchObject({ open_finance_movement_id: null, canceled_at: null });
  expect(mocks.transactions.mock.calls[0][0].where.financial_institution_id).toBeUndefined();
  const bb = result.find(c => c.financial_institution_id === 'bb');
  expect(bb).toMatchObject({
    gross_amount: 22249.89, agency_commission: 1112.49, income_tax_withheld: 2102.61, net_amount: 19034.79,
    rent_transaction_id: 'rent', pending_transaction_ids: ['commission'], transaction_ids: ['rent', 'commission'],
  });
  expect(result.find(c => c.financial_institution_id === 'itau')?.transaction_ids).toEqual(['other-bank']);
});

it('desconta o IRRF lançado no contrato antigo do imóvel, mesmo sem a marcação de IRRF', async () => {
  vi.resetAllMocks();
  const current = { ...lease(), id: 'current', contract_number: '65/2026', end_date: new Date('2027-06-30') };
  const previous = { ...lease(), id: 'previous', contract_number: '65/2014', end_date: new Date('2026-08-30') };
  mocks.leases.mockResolvedValue([previous, current]);
  mocks.holidays.mockResolvedValue([]);
  const rows = [
    { ...transaction('rent', 'Aluguel do imóvel 4/10 - Contrato 65/2026', 22249.89, '2026-12-10'), lease_id: 'current' },
    { ...transaction('commission', 'Comissão 4/10 - Contrato 65/2026', 1112.49, '2026-12-10'), lease_id: 'current' },
    { ...transaction('irrf', 'IRRF retido Aluguel  - Contrato 65/2014 - Parcela 12/12', 2102.61, '2026-12-10'), lease_id: 'previous' },
  ];
  mocks.transactions.mockResolvedValue(rows);
  const search = { ...input, credit_date: '2026-12-10', credited_amount: 19034.79 };
  const repo = new PrismaLeaseCreditReconciliationRepository();
  const result = await repo.search('company', search);
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({
    lease_id: 'current', income_tax_withheld: 2102.61, net_amount: 19034.79, amount_matches: true,
    transaction_ids: ['rent', 'commission', 'irrf'],
  });

  // Com a marcação ligada, o valor lançado substitui o cálculo: não desconta duas vezes.
  current.property.income_tax_withholding = true;
  mocks.transactions.mockResolvedValue([rows[0], rows[1], { ...rows[2], amount: 2000 }]);
  expect((await repo.search('company', search))[0]).toMatchObject({ income_tax_withheld: 2000 });

  // IRRF de aplicação financeira não é retenção de aluguel.
  current.property.income_tax_withholding = false;
  mocks.transactions.mockResolvedValue([rows[0], rows[1], { ...rows[2], description: 'IRRF resgate CDB', lease_id: null }]);
  expect((await repo.search('company', search))[0]).toMatchObject({ income_tax_withheld: 0 });
});
