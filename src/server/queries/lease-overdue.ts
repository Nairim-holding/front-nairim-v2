import 'server-only';

import prisma from '@/infra/database/prisma';
import { withPermission } from '@/infra/auth/session';
import {
  daysBetween,
  isLeaseReceivableDue,
  overdueTotal,
  sortOverdueLeases,
  type LeaseNotificationChannel,
  type OverdueLease,
} from '@/core/entities/lease-overdue';
import { createDateLocal } from '@/shared/utils/date-utils';
import { matchReportLease } from '@/core/entities/lease-report-matching';
import { classifyLeaseReportTransaction } from '@/infra/repositories/prisma-lease-reports-repository';
import {
  addBusinessDays,
  fromDatabaseDate,
  holidaysForCity,
  nextBusinessDay,
} from '@/core/entities/credit-reconciliation';

/** Resumo usado pelo sininho e pelos cards da central de alertas. */
export interface LeaseOverdueSummary {
  items: OverdueLease[];
  total: number;
  critical: number;
  amount: number;
}

function todayInSaoPaulo(): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return createDateLocal(Number(value.year), Number(value.month), Number(value.day));
}

const AGENCY_CONTACTS = {
  where: { deleted_at: null }, orderBy: { created_at: 'asc' },
  select: {
    email: true, cellphone: true, phone: true, whatsapp_notification_phone: true,
    channels: {
      where: { deleted_at: null }, orderBy: { display_order: 'asc' },
      select: { kind: true, value: true },
    },
  },
} as const;

export function resolveAgencyAlertContact(contacts: Array<{
  email: string | null;
  cellphone: string | null;
  phone: string | null;
  whatsapp_notification_phone: string | null;
  channels: Array<{ kind: 'EMAIL' | 'CELLPHONE' | 'PHONE'; value: string }>;
}>): { email: string | null; phone: string | null } {
  let email: string | null = null;
  let phone: string | null = null;
  for (const contact of contacts) {
    email ||= contact.email?.trim()
      || contact.channels.find((channel) => channel.kind === 'EMAIL')?.value?.trim()
      || null;
    phone ||= contact.whatsapp_notification_phone?.trim() || null;
    if (email && phone) break;
  }
  return { email, phone };
}

/**
 * Consulta interna já escopada por empresa. Cada lançamento mensal vencido de
 * uma locação vira um alerta próprio; com isso duas competências atrasadas da
 * mesma locação não se escondem uma atrás da outra. Contratos já encerrados
 * entram sinalizados (`contract_ended`): a pendência continua em aberto e, fora
 * daqui, só aparecia no Relatório de atrasos. O alerta é sempre do contrato do
 * próprio lançamento (`lease_id`), nunca do contrato atual do mesmo imóvel.
 * Dívidas anteriores ao cancelamento continuam visíveis e são sinalizadas.
 *
 * `options.db` permite usar outro client (o somente leitura do assistente de
 * IA); `options.includeAgencyContacts: false` não lê os contatos da imobiliária.
 */
export async function findOverdueLeasesForCompany(
  companyId: string,
  options: { db?: typeof prisma; includeAgencyContacts?: boolean } = {},
): Promise<OverdueLease[]> {
  const { db = prisma, includeAgencyContacts = true } = options;
  const today = todayInSaoPaulo();
  const leaseWhere = {
    company_id: companyId,
    deleted_at: null,
    start_date: { lte: today },
  };
  const leaseSelect = {
    id: true, contract_number: true, start_date: true, end_date: true, canceled_at: true,
    rent_due_day: true, overdue_status: true, status: true,
    property: {
      select: {
        title: true,
        addresses: {
          where: { deleted_at: null }, take: 1,
          select: { address: { select: { city: true, state: true } } },
        },
      },
    },
    tenant: { select: { name: true } },
    agency: {
      select: {
        trade_name: true, legal_name: true,
        // Sem os contatos a chave fica fora da consulta; o tipo é mantido e o
        // consumo abaixo já trata a ausência (`?? []`).
        ...(includeAgencyContacts ? { contacts: AGENCY_CONTACTS } : {}) as { contacts: typeof AGENCY_CONTACTS },
      },
    },
  } as const;
  const rows = await db.transaction.findMany({
    where: {
      company_id: companyId,
      deleted_at: null,
      canceled_at: null,
      status: 'PENDING',
      effective_date: { lt: today },
      is_transfer: false,
      is_cancellation_charge: false,
      category: { type: 'INCOME' },
      OR: [{ lease_id: null }, { lease: { is: leaseWhere } }],
    },
    select: {
      id: true,
      amount: true,
      effective_date: true,
      event_date: true, lease_id: true, description: true, is_cancellation_charge: true,
      category: { select: { type: true } }, subcategory: { select: { name: true } },
      lease: { select: leaseSelect },
    },
    orderBy: [{ effective_date: 'asc' }, { created_at: 'asc' }],
  });

  // A base antiga tem receitas sem vínculo explícito. Usa o mesmo casamento
  // conservador do relatório, sem gravar ou atribuir ao contrato atual do imóvel.
  // Inclui todos os contratos no casamento para não esconder ambiguidades.
  const legacyLeases = rows.some((row) => !row.lease_id)
    ? await db.lease.findMany({ where: { company_id: companyId, deleted_at: null }, select: leaseSelect })
    : [];
  const resolved = rows.flatMap((row) => {
    if (classifyLeaseReportTransaction(row) !== 'rent') return [];
    const lease = row.lease_id ? row.lease : matchReportLease(row.description, row.event_date, legacyLeases);
    if (!lease || lease.start_date > today || !isLeaseReceivableDue(row.effective_date, lease.canceled_at)) return [];
    return [{ ...row, lease }];
  });
  const leaseIds = [...new Set(resolved.map((row) => row.lease.id))];
  const notices = leaseIds.length === 0 ? [] : await db.leaseNotification.findMany({
    where: {
      company_id: companyId,
      lease_id: { in: leaseIds },
      deleted_at: null,
    },
    select: {
      lease_id: true,
      reference_month: true,
      reference_year: true,
      sent_at: true,
      channel: true,
    },
    orderBy: { sent_at: 'desc' },
  });

  const relevantYears = [...new Set([
    today.getUTCFullYear(),
    ...resolved.map((row) => row.effective_date.getUTCFullYear()),
  ])];
  const registeredHolidays = relevantYears.length === 0 ? [] : await db.holiday.findMany({
    where: {
      company_id: companyId,
      deleted_at: null,
      date: {
        gte: createDateLocal(Math.min(...relevantYears), 1, 1),
        lte: createDateLocal(Math.max(...relevantYears), 12, 31),
      },
    },
    select: { date: true, scope: true, city: true, state: true },
  });

  const noticesByCompetence = new Map<string, {
    count: number;
    whatsappCount: number;
    latestAt: Date;
    latestChannel: LeaseNotificationChannel;
  }>();
  for (const notice of notices) {
    const key = `${notice.lease_id}:${notice.reference_year}:${notice.reference_month}`;
    const current = noticesByCompetence.get(key);
    if (current) {
      current.count += 1;
      if (notice.channel === 'WHATSAPP') current.whatsappCount += 1;
    }
    else noticesByCompetence.set(key, {
      count: 1,
      whatsappCount: notice.channel === 'WHATSAPP' ? 1 : 0,
      latestAt: notice.sent_at,
      latestChannel: notice.channel,
    });
  }

  const result: OverdueLease[] = [];
  for (const row of resolved) {
    const lease = row.lease;
    if (!lease) continue;
    const agencyContact = resolveAgencyAlertContact(lease.agency?.contacts ?? []);
    const city = lease.property.addresses[0]?.address.city ?? null;
    const holidays = holidaysForCity(registeredHolidays, city, relevantYears, lease.property.addresses[0]?.address.state);
    const dueDate = fromDatabaseDate(row.effective_date);
    const expectedCreditDate = nextBusinessDay(dueDate, holidays);
    const automaticNotificationDate = addBusinessDays(expectedCreditDate, 1, holidays);
    const todayLocal = fromDatabaseDate(today);
    if (todayLocal.getTime() < automaticNotificationDate.getTime()) continue;
    const month = row.event_date.getUTCMonth() + 1;
    const year = row.event_date.getUTCFullYear();
    const notification = noticesByCompetence.get(`${lease.id}:${year}:${month}`);

    result.push({
      transaction_id: row.id,
      lease_id: lease.id,
      contract_number: lease.contract_number,
      contract_ended: lease.end_date.getTime() < today.getTime(),
      contract_canceled: lease.status === 'CANCELED',
      property_title: lease.property.title,
      tenant_name: lease.tenant.name,
      agency_name: lease.agency?.trade_name || lease.agency?.legal_name || 'Imobiliária não informada',
      rent_due_day: lease.rent_due_day,
      due_date: row.effective_date,
      automatic_notification_date: automaticNotificationDate,
      days_overdue: daysBetween(row.effective_date, today),
      amount: Number(row.amount),
      reference_month: month,
      reference_year: year,
      overdue_status: lease.overdue_status,
      agency_email: agencyContact.email,
      agency_phone: agencyContact.phone,
      last_notified_at: notification?.latestAt ?? null,
      notification_count: notification?.count ?? 0,
      whatsapp_notification_count: notification?.whatsappCount ?? 0,
      last_notification_channel: notification?.latestChannel ?? null,
    });
  }

  return sortOverdueLeases(result);
}

export async function listOverdueLeasesData(): Promise<LeaseOverdueSummary> {
  return withPermission('leases', 'view', async (session) => {
    const items = await findOverdueLeasesForCompany(session.company_id);
    return {
      items,
      total: items.length,
      critical: items.filter((item) => item.days_overdue > 30).length,
      amount: overdueTotal(items),
    };
  });
}
