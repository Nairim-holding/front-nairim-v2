import type { OpenFinanceMovement, OpenFinancePeriod } from '@/core/entities/open-finance';
import {
  canReconcile, DAY_MS, MATCH_DAYS, netMatches, publicLeaseGroup, type Decision, type MovementReference,
  type ReconciliationData, type StatementRow, type ViewAccess,
} from '@/core/entities/open-finance-reconciliation';
import { ConflictError, ForbiddenError, ValidationError } from '@/core/errors/domain-errors';
import type { ReconciliationRepository } from '@/core/repositories/open-finance-reconciliation-repository';
import type { CreateTransactionUseCase } from '@/core/use-cases/financial-transaction/crud';
import type { OpenFinanceUseCases } from '@/core/use-cases/open-finance/connection';
import { suggest, validClassification, type Advisor } from '@/core/use-cases/open-finance/suggestions';

function matches(data: ReconciliationData, movement: OpenFinanceMovement) {
  return data.candidates.filter(c => c.amount === movement.amount
    && Math.abs(Date.parse(c.date) - Date.parse(movement.date)) <= MATCH_DAYS * DAY_MS);
}

export class ReconcileStatement {
  constructor(
    private readonly bank: Pick<OpenFinanceUseCases, 'getStatement'>,
    private readonly repository: ReconciliationRepository,
    private readonly create: Pick<CreateTransactionUseCase, 'execute'>,
  ) {}

  async statement(companyId: string, period: OpenFinancePeriod, access: ViewAccess) {
    const page = await this.bank.getStatement(companyId, period);
    if (page.status !== 'ready') return page;
    const [data, institutions] = await Promise.all([
      this.repository.find(companyId, page.movements),
      access('financial-institutions') ? this.repository.institutions(companyId) : [],
    ]);
    // Crédito sem lançamento de mesmo valor pode ser o líquido de uma locação.
    const credits = page.movements.filter(m => m.amount > 0 && canReconcile(m) && !data.linked.has(m.id)
      && !data.ignored.has(m.id) && matches(data, m).length === 0);
    const groupsByDate = new Map(await Promise.all([...new Set(credits.map(m => m.date))].map(async date =>
      [date, await this.repository.leaseGroups(companyId, date).catch(() => [])] as const)));
    const movements: StatementRow[] = page.movements.map(movement => ({
      ...movement, period, linked: data.linked.get(movement.id) ?? null, ignored: data.ignored.has(movement.id),
      matches: matches(data, movement).map(({ id, institutionId, description, date, status }) => ({
        id, institutionId, description, date, status,
      })),
      leases: credits.includes(movement)
        ? (groupsByDate.get(movement.date) ?? []).filter(g => netMatches(g, movement.amount)).map(publicLeaseGroup)
        : [],
    }));
    return { ...page, movements, institutions };
  }

  private async leasesFor(companyId: string, movement: OpenFinanceMovement, institutionId: string) {
    if (movement.amount <= 0) return [];
    return (await this.repository.leaseGroups(companyId, movement.date, institutionId))
      .filter(g => netMatches(g, movement.amount));
  }

  private async movement(companyId: string, ref: Omit<MovementReference, 'institutionId'>) {
    const page = await this.bank.getStatement(companyId, ref.period);
    const movement = page.status === 'ready' && page.movements.find(m => m.id === ref.movementId);
    if (!movement || movement.date !== ref.date || movement.amount !== ref.amount) {
      throw new ConflictError('Movimento indisponível ou alterado. Consulte o extrato novamente.');
    }
    return movement;
  }

  private async load(companyId: string, ref: MovementReference, access: ViewAccess) {
    if (!access('financial-institutions')) throw new ForbiddenError('Sem acesso às instituições financeiras.');
    const movement = await this.movement(companyId, ref);
    if (!canReconcile(movement)) throw new ConflictError('Movimento indisponível ou alterado. Consulte o extrato novamente.');
    const data = await this.repository.find(companyId, [movement], ref.institutionId);
    if (data.linked.has(movement.id)) throw new ConflictError('Movimento já vinculado. Consulte o extrato novamente.');
    if (data.ignored.has(movement.id)) throw new ConflictError('Movimento ignorado. Desfaça o "Ignorar" no extrato para lançá-lo.');
    return { movement, candidates: matches(data, movement) };
  }

  /**
   * "Ignorar": o movimento não terá lançamento próprio (ex.: guia única de PIS + COFINS,
   * que no sistema são dois lançamentos). Desfazer volta o movimento para a conciliação.
   */
  async ignore(companyId: string, ref: Omit<MovementReference, 'institutionId'>, ignored: boolean) {
    if (ignored) {
      const movement = await this.movement(companyId, ref);
      const data = await this.repository.find(companyId, [movement]);
      if (data.linked.has(movement.id)) throw new ConflictError('Movimento já vinculado. Consulte o extrato novamente.');
    }
    await this.repository.setIgnored(companyId, ref.movementId, ignored);
    return { ignored };
  }

  async review(companyId: string, ref: MovementReference, access: ViewAccess, advise: Advisor) {
    const { movement, candidates } = await this.load(companyId, ref, access);
    const [catalog, history, leases] = await Promise.all([
      this.repository.catalog(companyId, movement, access),
      this.repository.history(companyId, ref.institutionId, movement),
      this.leasesFor(companyId, movement, ref.institutionId),
    ]);
    return { catalog, leases: leases.map(publicLeaseGroup), ...await suggest(movement, candidates, catalog, history, advise) };
  }

  async confirm(companyId: string, ref: MovementReference, access: ViewAccess, decision: Decision) {
    const { movement, candidates } = await this.load(companyId, ref, access);
    if (decision.kind === 'link') {
      const match = candidates.find(c => c.id === decision.transactionId && c.version === decision.version);
      if (!match) throw new ConflictError('O lançamento mudou. Revise o movimento novamente.');
      if (match.transfer && match.status === 'PENDING') {
        throw new ValidationError('Conclua a transferência entre contas em Lançamentos antes de vincular.');
      }
      await this.repository.link(companyId, movement, match);
      return { id: match.id, description: match.description };
    }
    if (decision.kind === 'lease') {
      // Recalcula no servidor: o navegador só informa qual locação foi escolhida.
      const group = (await this.leasesFor(companyId, movement, ref.institutionId)).find(g => g.leaseId === decision.leaseId);
      if (!group) throw new ConflictError('O repasse desta locação mudou. Revise o movimento novamente.');
      await this.repository.linkLease(companyId, movement, group);
      return { id: group.rentTransactionId, description: 'Repasse de locação · ' + group.property };
    }
    if (candidates.some(c => !decision.reviewedIds.includes(c.id))) {
      throw new ConflictError('Há outro lançamento compatível. Revise o movimento novamente.');
    }
    const catalog = await this.repository.catalog(companyId, movement, access);
    if (!validClassification(decision.classification, catalog)) {
      throw new ValidationError('Confira a categoria, subcategoria, centro e contato selecionados.');
    }
    const created = await this.create.execute({
      ...decision.classification, description: decision.description, event_date: decision.eventDate,
      effective_date: movement.date, amount: Math.abs(movement.amount), status: 'COMPLETED',
      financial_institution_id: ref.institutionId, open_finance_movement_id: movement.id,
    });
    return { id: created.id, description: decision.description };
  }
}
