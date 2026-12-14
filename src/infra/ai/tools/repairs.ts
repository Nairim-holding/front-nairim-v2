/**
 * `listar_reparos`: reparos e reformas dos imóveis, com situação, custo e
 * fornecedor. A descrição e o nome do profissional são texto livre: vão só para
 * a tabela na tela, nunca para o modelo.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { REPAIR_EVENT_LABELS, REPAIR_PROBLEM_LABELS, REPAIR_STATUS_LABELS } from '@/core/entities/repair';
import { formatBRL, formatDateBR, isoDate, sumMoney } from '@/core/ai/format';
import type { Prisma } from '@/generated/prisma/client';
import {
  assertPeriod, dateArg, defineTool, enumOf, found, idFromRef, INTEGER, limitArg, nothingFound,
  nullable, parameters, refArg, STRING,
} from './shared';

const STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
const label = <Key extends string>(labels: Record<Key, string>, key: string) => labels[key as Key] ?? key;

export const repairListTool = defineTool({
  name: 'listar_reparos',
  description: 'Reparos e reformas dos imóveis: quantos, em que situação (planejado, em andamento, concluído, cancelado), tipo do problema, fornecedor e custo (serviço + materiais), com total e totais por situação. Use para "quais reformas estão em andamento" e "reparos do imóvel X". É o cadastro de obras da tela Reparos, NÃO o financeiro: para "quanto gastei com manutenção" ou qualquer despesa, use resumo_financeiro. O período filtra pela data do evento.',
  parameters: parameters({
    status: nullable({ type: 'array', items: enumOf(...STATUSES) }, 'null = todas as situações'),
    de: nullable(STRING, 'AAAA-MM-DD, data do evento (início)'),
    ate: nullable(STRING, 'AAAA-MM-DD, data do evento (fim)'),
    imovel_ref: nullable(STRING, 'Só deste imóvel (referência como IMV-4)'),
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20)'),
  }),
  schema: z.object({
    status: z.array(z.enum(STATUSES)).max(4).nullish(),
    de: dateArg.nullish(),
    ate: dateArg.nullish(),
    imovel_ref: refArg,
    limite: limitArg,
  }).strict(),
  resources: ['repairs'],
  progress: 'Consultando reparos',
  async execute(args, { db, companyId, refs }) {
    if (args.de && args.ate) assertPeriod(args.de, args.ate);
    const propertyId = idFromRef(refs, args.imovel_ref, 'property');
    const statuses = args.status?.length ? args.status : null;
    const where: Prisma.RepairWhereInput = {
      company_id: companyId,
      deleted_at: null,
      ...(statuses ? { status: { in: statuses } } : {}),
      ...(propertyId ? { property_id: propertyId } : {}),
      ...((args.de || args.ate) ? {
        event_date: { ...(args.de ? { gte: new Date(args.de) } : {}), ...(args.ate ? { lte: new Date(args.ate) } : {}) },
      } : {}),
    };
    const criteria = [
      statuses ? statuses.map((status) => label(REPAIR_STATUS_LABELS, status).toLowerCase()).join(', ') : 'todas as situações',
      args.de ? `a partir de ${formatDateBR(args.de)}` : '',
      args.ate ? `até ${formatDateBR(args.ate)}` : '',
      propertyId ? 'do imóvel indicado' : '',
    ].filter(Boolean).join(' · ');
    const source = { module: 'Reparos', label: `Reparos e reformas: ${criteria}`, href: '/dashboard/reparos' };

    const [grouped, repairs] = await Promise.all([
      db.repair.groupBy({ by: ['status'], where, _count: { _all: true }, _sum: { service_amount: true, materials_amount: true } }),
      db.repair.findMany({
        where,
        orderBy: [{ event_date: 'desc' }, { id: 'asc' }],
        take: args.limite,
        select: {
          id: true, event_date: true, event_type: true, problem_type: true, status: true, description: true, professional: true,
          service_amount: true, materials_amount: true, completion_date: true,
          property: { select: { id: true, title: true } },
          supplier: { select: { id: true, legal_name: true, trade_name: true } },
        },
      }),
    ]);
    const total = grouped.reduce((sum, group) => sum + group._count._all, 0);
    if (!total) return nothingFound(source);

    const cost = (group: (typeof grouped)[number]) =>
      sumMoney([Number(group._sum.service_amount ?? 0), Number(group._sum.materials_amount ?? 0)]);
    const totalCost = sumMoney(grouped.map(cost));
    const costOf = (repair: (typeof repairs)[number]) => sumMoney([Number(repair.service_amount), Number(repair.materials_amount)]);
    const supplierName = (repair: (typeof repairs)[number]) => repair.supplier?.trade_name || repair.supplier?.legal_name || null;

    return found({
      source,
      total,
      truncated: total > repairs.length,
      rowCount: repairs.length,
      data: {
        custo_total_formatado: formatBRL(totalCost),
        por_situacao: grouped.map((group) => ({
          situacao: label(REPAIR_STATUS_LABELS, group.status),
          quantidade: group._count._all,
          custo_formatado: formatBRL(cost(group)),
        })),
        itens: repairs.map((repair) => ({
          imovel: refs.tag('property', repair.property.id, repair.property.title),
          data: formatDateBR(repair.event_date),
          tipo: label(REPAIR_EVENT_LABELS, repair.event_type),
          problema: label(REPAIR_PROBLEM_LABELS, repair.problem_type),
          situacao: label(REPAIR_STATUS_LABELS, repair.status),
          fornecedor: repair.supplier ? refs.tag('supplier', repair.supplier.id, supplierName(repair) ?? '') : null,
          custo_formatado: formatBRL(costOf(repair)),
          servico_formatado: formatBRL(Number(repair.service_amount)),
          materiais_formatado: formatBRL(Number(repair.materials_amount)),
        })),
      },
      block: {
        kind: 'table',
        title: 'Reparos e reformas',
        total,
        truncated: total > repairs.length,
        columns: [
          { key: 'imovel', label: 'Imóvel', format: 'text' },
          { key: 'data', label: 'Data', format: 'date' },
          { key: 'tipo', label: 'Tipo', format: 'text' },
          { key: 'problema', label: 'Problema', format: 'text' },
          { key: 'descricao', label: 'Descrição', format: 'text' },
          { key: 'fornecedor', label: 'Fornecedor', format: 'text' },
          { key: 'situacao', label: 'Situação', format: 'text' },
          { key: 'custo', label: 'Custo', format: 'currency' },
        ],
        rows: repairs.map((repair) => ({
          id: repair.id,
          href: '/dashboard/reparos',
          cells: {
            imovel: repair.property.title,
            data: isoDate(repair.event_date),
            tipo: label(REPAIR_EVENT_LABELS, repair.event_type),
            problema: label(REPAIR_PROBLEM_LABELS, repair.problem_type),
            descricao: repair.description,
            fornecedor: supplierName(repair),
            situacao: label(REPAIR_STATUS_LABELS, repair.status),
            custo: costOf(repair),
          },
        })),
      },
    });
  },
});
