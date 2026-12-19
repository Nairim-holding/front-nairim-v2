/**
 * `listar_contratos` e `alugueis_em_atraso`.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { rankingChart } from '@/core/ai/charts';
import { formatBRL, formatDateBR, isoDate, sumMoney } from '@/core/ai/format';
import type { Prisma } from '@/generated/prisma/client';
import { findOverdueLeasesForCompany } from '@/server/queries/lease-overdue';
import { expiringLimit, leaseStatusByDate } from '@/shared/utils/lease-status';
import {
  dateArg, defineTool, enumOf, found, idFromRef, INTEGER, limitArg, nothingFound,
  nullable, parameters, refArg, STRING,
} from './shared';

const STATUS = ['ACTIVE', 'EXPIRING', 'EXPIRED', 'CANCELED'] as const;
const STATUS_LABEL = { ACTIVE: 'Ativo', EXPIRING: 'Vencendo', EXPIRED: 'Vencido', CANCELED: 'Cancelado' } as const;
const leaseHref = (id: string) => `/dashboard/locacoes/visualizar/${id}`;

export const leaseListTool = defineTool({
  name: 'listar_contratos',
  description: 'Lista locações (contratos de aluguel), com aluguel, datas, dias até o término e índice de reajuste. Use para contratos vigentes (ACTIVE e EXPIRING), vencendo no próximo mês (EXPIRING), vencidos ou cancelados, término num período, o contrato mais antigo ou o de maior aluguel, contratos de um índice de reajuste (IGPM, IPCA…), ou de um imóvel, inquilino ou proprietário já identificado por referência.',
  parameters: parameters({
    status: nullable({ type: 'array', items: enumOf(...STATUS) }, 'null = todos, exceto cancelados'),
    termino_de: nullable(STRING, 'AAAA-MM-DD'),
    termino_ate: nullable(STRING, 'AAAA-MM-DD'),
    imovel_ref: nullable(STRING, 'Referência como IMV-4'),
    inquilino_ref: nullable(STRING, 'Referência como INQ-2'),
    proprietario_ref: nullable(STRING, 'Referência como PRO-1'),
    indice_de_reajuste: nullable(STRING, 'Código do índice, ex.: IGPM, IPCA'),
    ordenar_por: nullable(enumOf('termino', 'valor_aluguel', 'inicio'), 'null = termino'),
    sentido: nullable(enumOf('crescente', 'decrescente'), 'null = término crescente; aluguel e início decrescente. Use crescente em início para o contrato MAIS ANTIGO e em aluguel para o MENOR aluguel'),
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20)'),
  }),
  schema: z.object({
    status: z.array(z.enum(STATUS)).max(4).nullish(),
    termino_de: dateArg.nullish(),
    termino_ate: dateArg.nullish(),
    imovel_ref: refArg,
    inquilino_ref: refArg,
    proprietario_ref: refArg,
    indice_de_reajuste: z.string().trim().min(2).max(20).nullish(),
    ordenar_por: z.enum(['termino', 'valor_aluguel', 'inicio']).nullish(),
    sentido: z.enum(['crescente', 'decrescente']).nullish(),
    limite: limitArg,
  }).strict(),
  resources: ['leases'],
  progress: 'Consultando locações',
  async execute(args, { db, companyId, today, refs }) {
    const statuses = args.status?.length ? args.status : null;
    const soon = expiringLimit(today);
    const byStatus: Record<(typeof STATUS)[number], Prisma.LeaseWhereInput> = {
      ACTIVE: { status: { not: 'CANCELED' }, end_date: { gt: soon } },
      EXPIRING: { status: { not: 'CANCELED' }, end_date: { gte: today, lte: soon } },
      EXPIRED: { status: { not: 'CANCELED' }, end_date: { lt: today } },
      CANCELED: { status: 'CANCELED' },
    };
    const conditions: Prisma.LeaseWhereInput[] = [
      statuses ? { OR: statuses.map((status) => byStatus[status]) } : { status: { not: 'CANCELED' } },
    ];
    if (args.termino_de) conditions.push({ end_date: { gte: new Date(args.termino_de) } });
    if (args.termino_ate) conditions.push({ end_date: { lte: new Date(args.termino_ate) } });

    const propertyId = idFromRef(refs, args.imovel_ref, 'property');
    const tenantId = idFromRef(refs, args.inquilino_ref, 'tenant');
    const ownerId = idFromRef(refs, args.proprietario_ref, 'owner');
    const where: Prisma.LeaseWhereInput = {
      company_id: companyId,
      deleted_at: null,
      AND: conditions,
      ...(propertyId ? { property_id: propertyId } : {}),
      ...(tenantId ? { tenant_id: tenantId } : {}),
      ...(ownerId ? { owner_id: ownerId } : {}),
      ...(args.indice_de_reajuste ? { adjustment_index: { is: { code: { equals: args.indice_de_reajuste, mode: 'insensitive' as const } } } } : {}),
    };

    const criteria = [
      statuses ? statuses.map((status) => STATUS_LABEL[status].toLowerCase()).join(', ') : 'não cancelados',
      args.termino_de ? `término a partir de ${formatDateBR(args.termino_de)}` : '',
      args.termino_ate ? `término até ${formatDateBR(args.termino_ate)}` : '',
      propertyId ? 'do imóvel indicado' : '',
      tenantId ? 'do inquilino indicado' : '',
      ownerId ? 'do proprietário indicado' : '',
      args.indice_de_reajuste ? `índice de reajuste ${args.indice_de_reajuste.toUpperCase()}` : '',
    ].filter(Boolean).join(' · ');
    const source = { module: 'Locações', label: `Contratos de locação: ${criteria}`, href: '/dashboard/locacoes' };

    const order = args.ordenar_por === 'valor_aluguel' ? { field: 'rent_amount' as const, direction: 'desc' as const }
      : args.ordenar_por === 'inicio' ? { field: 'start_date' as const, direction: 'desc' as const } : { field: 'end_date' as const, direction: 'asc' as const };
    const direction = args.sentido ? (args.sentido === 'crescente' ? 'asc' : 'desc') : order.direction;
    const orderBy: Prisma.LeaseOrderByWithRelationInput = { [order.field]: direction };
    const [totals, leases] = await Promise.all([
      db.lease.aggregate({ where, _count: { _all: true }, _sum: { rent_amount: true } }),
      db.lease.findMany({
        where,
        orderBy: [orderBy, { id: 'asc' }],
        take: args.limite,
        select: {
          id: true, contract_number: true, start_date: true, end_date: true, rent_amount: true, status: true,
          property: { select: { id: true, title: true } },
          tenant: { select: { id: true, name: true } },
          owner: { select: { id: true, name: true } },
          adjustment_index: { select: { code: true } },
        },
      }),
    ]);
    const total = totals._count._all;
    if (!total) return nothingFound(source);

    const rows = leases.map((lease) => ({
      ...lease,
      rent: Number(lease.rent_amount),
      situation: STATUS_LABEL[lease.status === 'CANCELED' ? 'CANCELED' : leaseStatusByDate(lease.end_date, today)],
    }));

    return found({
      source,
      total,
      truncated: total > rows.length,
      rowCount: rows.length,
      data: {
        soma_dos_alugueis_formatado: formatBRL(Number(totals._sum.rent_amount ?? 0)),
        itens: rows.map((lease) => ({
          ref: refs.tag('lease', lease.id, `contrato ${lease.contract_number}`),
          imovel: refs.tag('property', lease.property.id, lease.property.title),
          inquilino: refs.tag('tenant', lease.tenant.id, lease.tenant.name),
          proprietario: refs.tag('owner', lease.owner.id, lease.owner.name),
          aluguel_formatado: formatBRL(lease.rent),
          inicio: formatDateBR(lease.start_date),
          termino: formatDateBR(lease.end_date),
          dias_para_o_termino: Math.round((lease.end_date.getTime() - today.getTime()) / 86_400_000),
          situacao: lease.situation,
          indice_de_reajuste: lease.adjustment_index?.code ?? null,
        })),
      },
      block: {
        kind: 'table',
        title: 'Contratos de locação',
        total,
        truncated: total > rows.length,
        columns: [
          { key: 'contrato', label: 'Contrato', format: 'text' },
          { key: 'imovel', label: 'Imóvel', format: 'text' },
          { key: 'inquilino', label: 'Inquilino', format: 'text' },
          { key: 'aluguel', label: 'Aluguel', format: 'currency' },
          { key: 'termino', label: 'Término', format: 'date' },
          { key: 'indice', label: 'Índice de reajuste', format: 'text' },
          { key: 'situacao', label: 'Situação', format: 'text' },
        ],
        rows: rows.map((lease) => ({
          id: lease.id,
          href: leaseHref(lease.id),
          cells: {
            contrato: lease.contract_number,
            imovel: lease.property.title,
            inquilino: lease.tenant.name,
            aluguel: lease.rent,
            termino: isoDate(lease.end_date),
            indice: lease.adjustment_index?.code ?? null,
            situacao: lease.situation,
          },
        })),
      },
    });
  },
});

export const overdueRentTool = defineTool({
  name: 'alugueis_em_atraso',
  description: 'Aluguéis vencidos e não recebidos (inadimplência), com vencimento, dias de atraso e valor. Mesmo cálculo do alerta de atrasos do sistema. Sem agrupar, lista cada pendência. Com agrupar_por = inquilino ou imovel, soma o que cada inquilino (ou imóvel) deve e ordena do maior devedor para o menor: use para "quem mais deve", "ranking de inadimplência" e "quanto o inquilino X deve no total".',
  parameters: parameters({
    dias_minimos: nullable(INTEGER, 'Só atrasos com pelo menos tantos dias (1 a 365)'),
    agrupar_por: nullable(enumOf('inquilino', 'imovel'), 'null = lista cada pendência; inquilino/imovel = total devido por inquilino ou imóvel'),
    inquilino_ref: nullable(STRING, 'Só as pendências deste inquilino (referência como INQ-2)'),
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20)'),
  }),
  schema: z.object({
    dias_minimos: z.number().int().min(1).max(365).nullish(),
    agrupar_por: z.enum(['inquilino', 'imovel']).nullish(),
    inquilino_ref: refArg,
    limite: limitArg,
  }).strict(),
  resources: ['leases'],
  progress: 'Consultando aluguéis em atraso',
  async execute(args, { db, companyId, today, refs }) {
    const minimum = args.dias_minimos ?? 0;
    const tenantId = idFromRef(refs, args.inquilino_ref, 'tenant');
    const source = {
      module: 'Locações',
      label: `Aluguéis em atraso em ${formatDateBR(today)}${minimum ? ` (a partir de ${minimum} dias)` : ''}${tenantId ? ' · do inquilino indicado' : ''}`,
      href: '/dashboard/locacoes/atrasadas',
    };
    // O inquilino e o imóvel de cada pendência vêm do contrato (a consulta de atraso só traz os nomes).
    const all = (await findOverdueLeasesForCompany(companyId, { db, includeAgencyContacts: false }))
      .filter((item) => item.days_overdue >= minimum);
    const links = await db.lease.findMany({
      where: { company_id: companyId, id: { in: [...new Set(all.map((item) => item.lease_id))] } },
      select: { id: true, property_id: true, tenant_id: true },
    });
    const linkOf = new Map(links.map((lease) => [lease.id, lease]));
    const overdue = tenantId ? all.filter((item) => linkOf.get(item.lease_id)?.tenant_id === tenantId) : all;
    if (!overdue.length) return nothingFound(source);

    const grandTotal = sumMoney(overdue.map((item) => item.amount));
    const summary = {
      total_em_atraso_formatado: formatBRL(grandTotal),
      quantidade_de_pendencias: overdue.length,
      contratos_com_atraso: new Set(overdue.map((item) => item.lease_id)).size,
    };

    if (args.agrupar_por) {
      const by = args.agrupar_por;
      const groups = new Map<string, { id: string; name: string; amounts: number[]; maxDays: number; leases: Set<string> }>();
      for (const item of overdue) {
        const link = linkOf.get(item.lease_id);
        const id = link ? (by === 'inquilino' ? link.tenant_id : link.property_id) : null;
        if (!id) continue;
        const group = groups.get(id) ?? {
          id, name: by === 'inquilino' ? item.tenant_name : item.property_title, amounts: [], maxDays: 0, leases: new Set<string>(),
        };
        group.amounts.push(item.amount);
        group.maxDays = Math.max(group.maxDays, item.days_overdue);
        group.leases.add(item.lease_id);
        groups.set(id, group);
      }
      const ranked = [...groups.values()]
        .map((group) => ({ ...group, total: sumMoney(group.amounts) }))
        .sort((a, b) => b.total - a.total || b.maxDays - a.maxDays || a.name.localeCompare(b.name, 'pt-BR'));
      const shownGroups = ranked.slice(0, args.limite);
      const label = by === 'inquilino' ? 'Inquilino' : 'Imóvel';
      return found({
        source,
        total: ranked.length,
        truncated: ranked.length > shownGroups.length,
        rowCount: shownGroups.length,
        data: {
          ...summary,
          agrupado_por: by,
          [`${by === 'inquilino' ? 'inquilinos' : 'imoveis'}_em_atraso`]: ranked.length,
          ranking: shownGroups.map((group) => ({
            [by === 'inquilino' ? 'inquilino' : 'imovel']: refs.tag(by === 'inquilino' ? 'tenant' : 'property', group.id, group.name),
            total_devido_formatado: formatBRL(group.total),
            pendencias: group.amounts.length,
            contratos: group.leases.size,
            maior_atraso_em_dias: group.maxDays,
          })),
        },
        block: {
          kind: 'table',
          title: `Inadimplência por ${label.toLowerCase()}`,
          total: ranked.length,
          truncated: ranked.length > shownGroups.length,
          columns: [
            { key: 'nome', label, format: 'text' },
            { key: 'pendencias', label: 'Pendências', format: 'number' },
            { key: 'dias', label: 'Maior atraso (dias)', format: 'number' },
            { key: 'total', label: 'Total devido', format: 'currency' },
          ],
          rows: shownGroups.map((group) => ({
            id: group.id,
            cells: { nome: group.name, pendencias: group.amounts.length, dias: group.maxDays, total: group.total },
          })),
        },
        charts: [rankingChart({
          title: `Inadimplência por ${label.toLowerCase()}`,
          subtitle: 'Total devido hoje',
          valueName: 'Total devido',
          tone: 'alert',
          items: ranked.map((group) => ({ label: group.name, value: group.total })),
        })],
      });
    }

    const shown = overdue.slice(0, args.limite);
    return found({
      source,
      total: overdue.length,
      truncated: overdue.length > shown.length,
      rowCount: shown.length,
      data: {
        ...summary,
        itens: shown.map((item) => {
          const link = linkOf.get(item.lease_id);
          return {
            ref: refs.tag('lease', item.lease_id, `contrato ${item.contract_number}`),
            imovel: link ? refs.tag('property', link.property_id, item.property_title) : null,
            inquilino: link ? refs.tag('tenant', link.tenant_id, item.tenant_name) : null,
            competencia: `${String(item.reference_month).padStart(2, '0')}/${item.reference_year}`,
            vencimento: formatDateBR(item.due_date),
            dias_de_atraso: item.days_overdue,
            valor_formatado: formatBRL(item.amount),
            contrato_encerrado: item.contract_ended || item.contract_canceled,
          };
        }),
      },
      block: {
        kind: 'table',
        title: 'Aluguéis em atraso',
        total: overdue.length,
        truncated: overdue.length > shown.length,
        columns: [
          { key: 'imovel', label: 'Imóvel', format: 'text' },
          { key: 'inquilino', label: 'Inquilino', format: 'text' },
          { key: 'vencimento', label: 'Vencimento', format: 'date' },
          { key: 'dias', label: 'Dias', format: 'number' },
          { key: 'valor', label: 'Valor', format: 'currency' },
        ],
        rows: shown.map((item) => ({
          id: item.transaction_id,
          href: leaseHref(item.lease_id),
          cells: {
            imovel: item.property_title,
            inquilino: item.tenant_name,
            vencimento: isoDate(item.due_date),
            dias: item.days_overdue,
            valor: item.amount,
          },
        })),
      },
    });
  },
});
