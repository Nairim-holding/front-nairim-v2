/**
 * `faturas_cartao`: faturas dos cartões de crédito (valor, vencimento, se está
 * paga). O nome do cartão pode ter o nome de uma pessoa: vai como referência.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { formatBRL, formatDateBR, isoDate, sumMoney } from '@/core/ai/format';
import type { Prisma } from '@/generated/prisma/client';
import {
  dateArg, defineTool, enumOf, found, INTEGER, limitArg, nothingFound, nullable, parameters, STRING,
} from './shared';

const STATUS_LABEL = { PENDING: 'Em aberto', COMPLETED: 'Paga' } as const;
type InvoiceStatus = keyof typeof STATUS_LABEL;
const competence = (month: number, year: number) => `${String(month).padStart(2, '0')}/${year}`;

export const cardInvoiceTool = defineTool({
  name: 'faturas_cartao',
  description: 'Faturas dos cartões de crédito: competência, valor, vencimento e se está paga ou em aberto, com o total em aberto e o total pago. Use para "qual o valor da fatura do cartão", "faturas em aberto", "quanto tenho de cartão para pagar". O período filtra pelo vencimento da fatura.',
  parameters: parameters({
    situacao: nullable(enumOf('EM_ABERTO', 'PAGA', 'TODAS'), 'null = TODAS'),
    vencimento_de: nullable(STRING, 'AAAA-MM-DD'),
    vencimento_ate: nullable(STRING, 'AAAA-MM-DD'),
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20)'),
  }),
  schema: z.object({
    situacao: z.enum(['EM_ABERTO', 'PAGA', 'TODAS']).nullish(),
    vencimento_de: dateArg.nullish(),
    vencimento_ate: dateArg.nullish(),
    limite: limitArg,
  }).strict(),
  resources: ['financial-cards'],
  progress: 'Consultando faturas de cartão',
  async execute(args, { db, companyId, refs }) {
    const status: InvoiceStatus | null = args.situacao === 'EM_ABERTO' ? 'PENDING' : args.situacao === 'PAGA' ? 'COMPLETED' : null;
    const where: Prisma.InvoiceWhereInput = {
      company_id: companyId,
      deleted_at: null,
      ...(status ? { status } : {}),
      ...((args.vencimento_de || args.vencimento_ate) ? {
        due_date: {
          ...(args.vencimento_de ? { gte: new Date(args.vencimento_de) } : {}),
          ...(args.vencimento_ate ? { lte: new Date(args.vencimento_ate) } : {}),
        },
      } : {}),
    };
    const criteria = [
      status ? STATUS_LABEL[status].toLowerCase() : 'todas as situações',
      args.vencimento_de ? `vencimento a partir de ${formatDateBR(args.vencimento_de)}` : '',
      args.vencimento_ate ? `vencimento até ${formatDateBR(args.vencimento_ate)}` : '',
    ].filter(Boolean).join(' · ');
    const source = { module: 'Cartões', label: `Faturas de cartão: ${criteria}`, href: '/dashboard/cartoes' };

    const [grouped, invoices] = await Promise.all([
      db.invoice.groupBy({ by: ['status'], where, _count: { _all: true }, _sum: { total_amount: true, paid_amount: true } }),
      db.invoice.findMany({
        where,
        orderBy: [{ year: 'desc' }, { month: 'desc' }, { id: 'asc' }],
        take: args.limite,
        select: {
          id: true, month: true, year: true, total_amount: true, paid_amount: true, status: true, due_date: true, paid_date: true,
          card: { select: { id: true, name: true, brand: true } },
        },
      }),
    ]);
    const total = grouped.reduce((sum, group) => sum + group._count._all, 0);
    if (!total) return nothingFound(source);

    const sumOf = (target: InvoiceStatus) => grouped.find((group) => group.status === target);
    const open = sumOf('PENDING');
    const paid = sumOf('COMPLETED');

    return found({
      source,
      total,
      truncated: total > invoices.length,
      rowCount: invoices.length,
      data: {
        faturas_em_aberto: open?._count._all ?? 0,
        total_em_aberto_formatado: formatBRL(Number(open?._sum.total_amount ?? 0)),
        faturas_pagas: paid?._count._all ?? 0,
        total_pago_formatado: formatBRL(Number(paid?._sum.paid_amount ?? 0)),
        itens: invoices.map((invoice) => ({
          cartao: refs.tag('card', invoice.card.id, invoice.card.name),
          bandeira: invoice.card.brand,
          competencia: competence(invoice.month, invoice.year),
          valor_formatado: formatBRL(Number(invoice.total_amount)),
          situacao: STATUS_LABEL[invoice.status as InvoiceStatus] ?? invoice.status,
          vencimento: invoice.due_date ? formatDateBR(invoice.due_date) : null,
          pago_em: invoice.paid_date ? formatDateBR(invoice.paid_date) : null,
          valor_pago_formatado: invoice.status === 'COMPLETED' ? formatBRL(Number(invoice.paid_amount)) : null,
        })),
      },
      block: {
        kind: 'table',
        title: 'Faturas de cartão',
        total,
        truncated: total > invoices.length,
        columns: [
          { key: 'cartao', label: 'Cartão', format: 'text' },
          { key: 'competencia', label: 'Competência', format: 'text' },
          { key: 'vencimento', label: 'Vencimento', format: 'date' },
          { key: 'situacao', label: 'Situação', format: 'text' },
          { key: 'valor', label: 'Valor', format: 'currency' },
        ],
        rows: invoices.map((invoice) => ({
          id: invoice.id,
          cells: {
            cartao: invoice.card.name,
            competencia: competence(invoice.month, invoice.year),
            vencimento: invoice.due_date ? isoDate(invoice.due_date) : null,
            situacao: STATUS_LABEL[invoice.status as InvoiceStatus] ?? invoice.status,
            valor: sumMoney([Number(invoice.total_amount)]),
          },
        })),
      },
    });
  },
});
