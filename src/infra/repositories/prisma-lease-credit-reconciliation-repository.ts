import prisma from '@/infra/database/prisma';
import type { LeaseCreditReconciliationRepository } from '@/core/repositories/lease-credit-reconciliation-repository';
import {
  amountMatches,
  fromDatabaseDate,
  holidaysForCity,
  computeLeaseNetAmount,
  nextBusinessDay,
  round2,
  sortCandidates,
  type CompleteCreditReconciliationInput,
  type CreditCandidate,
  type CreditReconciliationSearchInput,
  type CreditSearchOptions,
} from '@/core/entities/credit-reconciliation';
import { WITHHOLDING_TOTAL_RATE } from '@/core/entities/lease-report';
import { createDateLocal } from '@/shared/utils/date-utils';
import { matchReportLease } from '@/core/entities/lease-report-matching';

type Kind = 'rent' | 'commission' | 'iptu' | 'condominium' | 'withholding' | 'other';

const COMBINING_MARKS = /[̀-ͯ]/g;

function normalize(value: string | null | undefined): string {
  return String(value ?? '').normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase().trim();
}

function kindOf(description: string): Kind {
  const first = normalize(description).split(/\s+/)[0];
  if (first === 'condominio') return 'condominium';
  if (first === 'aluguel') return 'rent';
  if (first === 'comissao') return 'commission';
  if (first === 'restituicao') return 'iptu';
  // Mesma convenção do Relatório de Locações ("IRRF retido Aluguel - Contrato…").
  if (first === 'irrf' && normalize(description).includes('aluguel')) return 'withholding';
  return 'other';
}

function parseCalendarDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

function dateKey(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

export class PrismaLeaseCreditReconciliationRepository implements LeaseCreditReconciliationRepository {
  async search(companyId: string, input: CreditReconciliationSearchInput, options: CreditSearchOptions = {}): Promise<CreditCandidate[]> {
    const creditDate = parseCalendarDate(input.credit_date);
    const rangeStart = new Date(creditDate);
    rangeStart.setDate(rangeStart.getDate() - 35);

    const [leases, registeredHolidays] = await Promise.all([
      prisma.lease.findMany({
        where: {
          company_id: companyId,
          deleted_at: null,
          status: { not: 'CANCELED' },
          ...(!options.allAgencies && { OR: [
            { agency_id: { in: input.agency_ids } },
            { agency_id: null, property: { agency_id: { in: input.agency_ids } } },
          ] }),
          start_date: { lte: createDateLocal(creditDate.getFullYear(), creditDate.getMonth() + 1, creditDate.getDate()) },
        },
        select: {
          id: true,
          property_id: true,
          contract_number: true,
          start_date: true,
          end_date: true,
          canceled_at: true,
          rent_amount: true,
          commission_amount: true,
          agency_commission: true,
          rent_due_day: true,
          tax_due_day: true,
          condo_due_day: true,
          agency: { select: { trade_name: true } },
          tenant: { select: { name: true } },
          property: {
            select: {
              title: true,
              agency: { select: { trade_name: true } },
              income_tax_withholding: true,
              addresses: {
                where: { deleted_at: null },
                take: 1,
                select: { address: { select: { city: true, state: true } } },
              },
            },
          },
        },
      }),
      prisma.holiday.findMany({
        where: {
          company_id: companyId,
          deleted_at: null,
          date: {
            gte: createDateLocal(rangeStart.getFullYear(), rangeStart.getMonth() + 1, rangeStart.getDate()),
            lte: createDateLocal(creditDate.getFullYear(), creditDate.getMonth() + 1, creditDate.getDate()),
          },
        },
        select: { date: true, scope: true, city: true, state: true },
      }),
    ]);

    const matchedLeases = leases.map((lease) => {
      const city = lease.property.addresses[0]?.address.city ?? null;
      const years = [...new Set([creditDate.getFullYear(), rangeStart.getFullYear()])];
      const holidays = holidaysForCity(registeredHolidays, city, years, lease.property.addresses[0]?.address.state);
      return { lease, holidays };
    });

    if (matchedLeases.length === 0) return [];

    const allPending = await prisma.transaction.findMany({
      where: {
        company_id: companyId,
        deleted_at: null,
        ...(options.includeCompleted
          ? { status: { in: ['PENDING', 'COMPLETED'] }, canceled_at: null, open_finance_movement_id: null }
          : { status: 'PENDING' }),
        is_cancellation_charge: false,
        financial_institution_id: input.financial_institution_id || undefined,
        OR: [
          { lease_id: { in: matchedLeases.map(({ lease }) => lease.id) } },
          { lease_id: null },
        ],
        effective_date: {
          gte: createDateLocal(rangeStart.getFullYear(), rangeStart.getMonth() + 1, rangeStart.getDate()),
          lte: createDateLocal(creditDate.getFullYear(), creditDate.getMonth() + 1, creditDate.getDate()),
        },
      },
      select: {
        id: true, lease_id: true, amount: true, description: true, effective_date: true,
        financial_institution_id: true, status: true,
      },
    });

    const leasesById = new Map(matchedLeases.map(({ lease }) => [lease.id, lease]));
    const holidaysByLeaseId = new Map(matchedLeases.map(({ lease, holidays }) => [lease.id, holidays]));
    // Sem conta informada (extrato), cada conta forma seus próprios grupos.
    const institutionIds = input.financial_institution_id
      ? [input.financial_institution_id]
      : [...new Set(allPending.map((transaction) => transaction.financial_institution_id))];
    return sortCandidates(institutionIds.flatMap((institutionId) => {
    const pending = input.financial_institution_id
      ? allPending
      : allPending.filter((transaction) => transaction.financial_institution_id === institutionId);
    const rentLeaseIdsByProperty = new Map<string, Set<string>>();
    for (const transaction of pending) {
      if (kindOf(transaction.description) !== 'rent') continue;
      const matched = transaction.lease_id
        ? leasesById.get(transaction.lease_id)
        : matchReportLease(transaction.description, transaction.effective_date, leases);
      if (!matched) continue;
      const holidays = holidaysByLeaseId.get(matched.id);
      if (!holidays || dateKey(nextBusinessDay(fromDatabaseDate(transaction.effective_date), holidays)) !== dateKey(creditDate)) continue;
      const ids = rentLeaseIdsByProperty.get(matched.property_id) ?? new Set<string>();
      ids.add(matched.id);
      rentLeaseIdsByProperty.set(matched.property_id, ids);
    }

    const candidates: CreditCandidate[] = matchedLeases.flatMap(({ lease, holidays }) => {
      const transactions = pending.filter((transaction) => {
        if (kindOf(transaction.description) === 'other') return false;
        const scheduledDate = fromDatabaseDate(transaction.effective_date);
        if (dateKey(nextBusinessDay(scheduledDate, holidays)) !== dateKey(creditDate)) return false;
        const rentLeaseIds = rentLeaseIdsByProperty.get(lease.property_id);
        const onlyRent = rentLeaseIds?.size === 1 && rentLeaseIds.has(lease.id);
        if (transaction.lease_id) {
          if (transaction.lease_id === lease.id) return true;
          // As parcelas do IRRF continuam no contrato antigo depois da renovação:
          // valem para o aluguel do mesmo imóvel quando só há um nesta data.
          return onlyRent && kindOf(transaction.description) === 'withholding'
            && leasesById.get(transaction.lease_id)?.property_id === lease.property_id;
        }

        // Lançamentos digitados diretamente na conta podem não ter lease_id.
        // O contrato na descrição identifica o imóvel; se só uma locação dele
        // tem aluguel nesta data, somamos o lançamento a essa locação.
        const linkedByDescription = matchReportLease(transaction.description, transaction.effective_date, leases);
        if (!linkedByDescription || linkedByDescription.property_id !== lease.property_id) return false;
        return onlyRent;
      });
      const rentTransactions = transactions.filter((transaction) => kindOf(transaction.description) === 'rent');
      if (rentTransactions.length === 0) return [];
      // The pending installment is authoritative: its due date and bank may
      // have been edited independently of the contract's current defaults.
      const dueDate = fromDatabaseDate(rentTransactions[0].effective_date);

      const sum = (kind: Kind) => round2(transactions
        .filter((transaction) => kindOf(transaction.description) === kind)
        .reduce((total, transaction) => total + Number(transaction.amount), 0));
      const gross = sum('rent') || Number(lease.rent_amount);
      const iptu = sum('iptu');
      const commissionFromTransactions = sum('commission');
      const configuredCommission = Number(lease.commission_amount ?? 0)
        || round2(gross * Number(lease.agency_commission ?? 0) / 100);
      const commission = commissionFromTransactions || configuredCommission;
      // O IRRF lançado vale mais que o percentual, e vale mesmo sem a marcação no imóvel.
      const withholding = sum('withholding')
        || (lease.property.income_tax_withholding ? round2(gross * WITHHOLDING_TOTAL_RATE) : 0);
      const net = computeLeaseNetAmount({
        gross_amount: gross,
        property_tax_refund: iptu,
        condominium_income: sum('condominium'),
        income_tax_withheld: withholding,
        agency_commission: commission,
      });

      return [{
        lease_id: lease.id,
        property_title: lease.property.title,
        tenant_name: lease.tenant.name,
        agency_name: lease.agency?.trade_name ?? lease.property.agency?.trade_name ?? '—',
        rent_due_day: lease.rent_due_day,
        tax_due_day: lease.tax_due_day,
        condo_due_day: lease.condo_due_day,
        gross_amount: gross,
        property_tax_refund: iptu,
        condominium_income: sum('condominium'),
        income_tax_withheld: withholding,
        agency_commission: commission,
        net_amount: net,
        rent_due_date: dateKey(dueDate),
        pending_transaction_ids: transactions.filter((transaction) => transaction.status !== 'COMPLETED').map((transaction) => transaction.id),
        amount_matches: amountMatches(net, input.credited_amount),
        financial_institution_id: institutionId,
        rent_transaction_id: rentTransactions[0].id,
        transaction_ids: transactions.map((transaction) => transaction.id),
      }];
    });

    return candidates;
    }));
  }

  async complete(companyId: string, input: CompleteCreditReconciliationInput) {
    // Reexecuta a busca no servidor: não confia em IDs ou valores calculados no
    // navegador e evita concluir parcelas que mudaram desde a pesquisa.
    const candidates = await this.search(companyId, input);
    const candidate = candidates.find((item) => item.lease_id === input.lease_id);
    if (!candidate) return { lease_id: input.lease_id, updated_transactions: 0 };

    const creditDate = parseCalendarDate(input.credit_date);
    const result = await prisma.transaction.updateMany({
      where: {
        company_id: companyId,
        id: { in: candidate.pending_transaction_ids },
        financial_institution_id: input.financial_institution_id,
        status: 'PENDING',
        deleted_at: null,
      },
      data: {
        status: 'COMPLETED',
        effective_date: createDateLocal(creditDate.getFullYear(), creditDate.getMonth() + 1, creditDate.getDate()),
      },
    });

    return { lease_id: input.lease_id, updated_transactions: result.count };
  }
}
