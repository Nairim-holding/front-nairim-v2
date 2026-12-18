import type { OpenFinanceMovement } from '@/core/entities/open-finance';
import { canReconcile, DAY_MS, MATCH_DAYS, type Candidate, type ViewAccess } from '@/core/entities/open-finance-reconciliation';
import { ConflictError, ValidationError } from '@/core/errors/domain-errors';
import type { ReconciliationRepository } from '@/core/repositories/open-finance-reconciliation-repository';
import prisma from '@/infra/database/prisma';

const nature = (movement: OpenFinanceMovement) => movement.amount > 0 ? 'INCOME' as const : 'EXPENSE' as const;
const active = { deleted_at: null, is_active: true };
const option = { id: true, name: true };
const available = {
  deleted_at: null, canceled_at: null, open_finance_movement_id: null, invoice_id: null, card_id: null,
};

function matchFilter(companyId: string, movement: OpenFinanceMovement) {
  const date = Date.parse(movement.date);
  return {
    amount: Math.abs(movement.amount),
    category: { company_id: companyId, type: nature(movement) },
    effective_date: { gte: new Date(date - MATCH_DAYS * DAY_MS), lte: new Date(date + MATCH_DAYS * DAY_MS) },
  };
}

export class PrismaOpenFinanceReconciliationRepository implements ReconciliationRepository {
  async institutions(companyId: string) {
    return prisma.financialInstitution.findMany({
      where: { company_id: companyId, ...active }, select: option, orderBy: { name: 'asc' },
    });
  }

  async find(companyId: string, movements: OpenFinanceMovement[], institutionId?: string) {
    if (institutionId && !await prisma.financialInstitution.findFirst({
      where: { company_id: companyId, id: institutionId, ...active }, select: { id: true },
    })) throw new ValidationError('Selecione uma instituição ativa da empresa.');

    const [links, rows] = await Promise.all([
      prisma.transaction.findMany({
        where: { company_id: companyId, open_finance_movement_id: { in: movements.map(m => m.id) } },
        select: { open_finance_movement_id: true, description: true, deleted_at: true, canceled_at: true },
      }),
      prisma.transaction.findMany({
        where: {
          company_id: companyId, ...available, financial_institution_id: institutionId,
          financial_institution: { company_id: companyId, ...active },
          OR: movements.filter(canReconcile).map(m => matchFilter(companyId, m)),
        },
        select: {
          id: true, description: true, amount: true, effective_date: true, status: true, updated_at: true,
          financial_institution_id: true, category: { select: { type: true } }, is_transfer: true,
        },
        orderBy: [{ effective_date: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const linked = new Map<string, string>();
    for (const row of links) {
      if (row.open_finance_movement_id) linked.set(row.open_finance_movement_id,
        row.deleted_at || row.canceled_at ? 'Lançamento excluído ou cancelado' : row.description || 'Lançamento sem descrição');
    }
    return {
      linked,
      candidates: rows.map(row => ({
        id: row.id, institutionId: row.financial_institution_id, description: row.description,
        amount: Number(row.amount) * (row.category.type === 'INCOME' ? 1 : -1),
        date: row.effective_date.toISOString().slice(0, 10), status: row.status,
        version: row.updated_at.toISOString(), transfer: row.is_transfer,
      })),
    };
  }

  async catalog(companyId: string, movement: OpenFinanceMovement, access: ViewAccess) {
    const where = { company_id: companyId, ...active };
    const typed = { ...where, type: nature(movement) };
    const orderBy = { name: 'asc' as const };
    const [categories, subcategories, centers, contacts] = await Promise.all([
      access('financial-categories') ? prisma.category.findMany({
        where: { ...typed, is_system: false }, select: option, orderBy,
      }) : [],
      access('financial-categories') ? prisma.subcategory.findMany({
        where: { ...where, category: { ...typed, is_system: false } }, select: { ...option, category_id: true }, orderBy,
      }) : [],
      access('financial-centers') ? prisma.center.findMany({ where: typed, select: option, orderBy }) : [],
      access('financial-suppliers') ? prisma.supplier.findMany({
        where, select: { id: true, legal_name: true }, orderBy: { legal_name: 'asc' },
      }) : [],
    ]);
    return { categories, subcategories, centers, suppliers: contacts.map(c => ({ id: c.id, name: c.legal_name })) };
  }

  async history(companyId: string, institutionId: string, movement: OpenFinanceMovement) {
    return prisma.transaction.findMany({
      where: {
        company_id: companyId, financial_institution_id: institutionId, deleted_at: null, canceled_at: null,
        status: 'COMPLETED', is_transfer: false, card_id: null, invoice_id: null,
        category: { company_id: companyId, type: nature(movement) }, effective_date: { lte: new Date(movement.date) },
      },
      select: { description: true, category_id: true, subcategory_id: true, supplier_id: true, center_id: true },
      orderBy: [{ effective_date: 'desc' }, { id: 'asc' }], take: 500,
    });
  }

  async link(companyId: string, movement: OpenFinanceMovement, candidate: Candidate) {
    const pending = candidate.status === 'PENDING';
    const result = await prisma.transaction.updateMany({
      where: {
        ...available, ...matchFilter(companyId, movement), company_id: companyId, id: candidate.id,
        financial_institution_id: candidate.institutionId, updated_at: new Date(candidate.version),
        status: candidate.status, ...(pending && { is_transfer: false }),
      },
      data: {
        open_finance_movement_id: movement.id,
        ...(pending && { status: 'COMPLETED', effective_date: new Date(movement.date) }),
      },
    });
    if (result.count !== 1) throw new ConflictError('O lançamento mudou. Consulte o extrato novamente.');
  }
}
