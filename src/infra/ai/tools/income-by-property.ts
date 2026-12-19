/**
 * `receita_por_imovel`: quanto cada imóvel (ou os imóveis de um proprietário)
 * gerou de receita num período. O lançamento financeiro não guarda o imóvel; o
 * vínculo é o contrato de locação. Lançamentos antigos sem `lease_id` são ligados
 * ao contrato pela mesma regra conservadora dos relatórios (descrição cita o
 * contrato ou o nome do imóvel); o que não casa fica de fora e é informado.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { periodTitle, rankingChart } from '@/core/ai/charts';
import { formatBRL, formatDateBR, sumMoney } from '@/core/ai/format';
import { matchReportLease } from '@/core/entities/lease-report-matching';
import type { Prisma } from '@/generated/prisma/client';
import { classifyLeaseReportTransaction } from '@/infra/repositories/prisma-lease-reports-repository';
import { parseLocalDate } from '@/shared/utils/date-utils';
import { propertyHref } from './property-data';
import {
  assertPeriod, assertScan, dateArg, defineTool, enumOf, found, idFromRef, INTEGER, limitArg, MAX_SCAN_ROWS,
  nothingFound, nullable, parameters, refArg, STRING, ToolLimitError,
} from './shared';

export const incomeByPropertyTool = defineTool({
  name: 'receita_por_imovel',
  description: 'Quanto cada imóvel gerou de receita (aluguéis e demais receitas ligadas ao contrato) num período, do maior para o menor; com proprietario_ref, só os imóveis daquele proprietário (quanto o proprietário recebeu). Use para "qual imóvel rende mais", "receita por imóvel", "quanto o imóvel X rendeu", "quanto o proprietário Y recebeu de aluguel". Considera só receitas ligadas a um contrato de locação; informa à parte as que não foi possível ligar.',
  parameters: parameters({
    de: { type: 'string', description: 'AAAA-MM-DD' },
    ate: { type: 'string', description: 'AAAA-MM-DD' },
    situacao: nullable(enumOf('REALIZADO', 'PREVISTO', 'TODOS'), 'null = REALIZADO (já recebido)'),
    proprietario_ref: nullable(STRING, 'Só os imóveis deste proprietário (referência como PRO-1)'),
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20)'),
  }),
  schema: z.object({
    de: dateArg,
    ate: dateArg,
    situacao: z.enum(['REALIZADO', 'PREVISTO', 'TODOS']).nullish(),
    proprietario_ref: refArg,
    limite: limitArg,
  }).strict(),
  resources: ['financial-reports'],
  progress: 'Somando a receita por imóvel',
  async execute(args, { db, companyId, refs }) {
    assertPeriod(args.de, args.ate);
    const ownerId = idFromRef(refs, args.proprietario_ref, 'owner');
    const situation = args.situacao ?? 'REALIZADO';
    const status = situation === 'REALIZADO' ? ('COMPLETED' as const) : situation === 'PREVISTO' ? ('PENDING' as const) : undefined;
    const source = {
      module: 'Relatórios financeiros',
      label: `Receitas por imóvel de ${formatDateBR(args.de)} a ${formatDateBR(args.ate)} (data efetiva, ${situation === 'REALIZADO' ? 'recebidas' : situation === 'PREVISTO' ? 'previstas' : 'recebidas e previstas'})${ownerId ? ' · do proprietário indicado' : ''}`,
      href: '/dashboard/relatorios',
    };
    const where: Prisma.TransactionWhereInput = {
      company_id: companyId,
      deleted_at: null,
      is_transfer: false,
      category: { type: 'INCOME' },
      effective_date: { gte: parseLocalDate(args.de), lte: parseLocalDate(args.ate) },
      ...(status ? { status } : {}),
    };

    const [byLease, unlinked, leases] = await Promise.all([
      db.transaction.groupBy({ by: ['lease_id'], where: { ...where, lease_id: { not: null } }, _sum: { amount: true }, _count: { _all: true } }),
      db.transaction.findMany({
        where: { ...where, lease_id: null },
        select: {
          amount: true, description: true, event_date: true, is_cancellation_charge: true, lease_id: true,
          category: { select: { type: true } }, subcategory: { select: { name: true } },
        },
        take: MAX_SCAN_ROWS,
      }),
      db.lease.findMany({
        where: { company_id: companyId, deleted_at: null, ...(ownerId ? { owner_id: ownerId } : {}) },
        select: {
          id: true, contract_number: true, start_date: true, end_date: true, canceled_at: true,
          property: { select: { id: true, title: true } },
        },
        take: MAX_SCAN_ROWS,
      }),
    ]);
    if (byLease.length > MAX_SCAN_ROWS) throw new ToolLimitError();
    assertScan(unlinked, leases);

    const properties = new Map<string, { id: string; title: string; amounts: number[]; entries: number }>();
    const add = (property: { id: string; title: string }, amount: number, entries: number) => {
      const entry = properties.get(property.id) ?? { id: property.id, title: property.title, amounts: [], entries: 0 };
      entry.amounts.push(amount);
      entry.entries += entries;
      properties.set(property.id, entry);
    };

    const leaseOf = new Map(leases.map((lease) => [lease.id, lease]));
    for (const row of byLease) {
      const lease = leaseOf.get(row.lease_id as string);
      if (lease) add(lease.property, Number(row._sum.amount ?? 0), row._count._all);
    }
    // Lançamentos antigos sem vínculo: só os de aluguel, e só quando o contrato é inequívoco.
    let unmatched = 0;
    let unmatchedCount = 0;
    for (const row of unlinked) {
      const lease = classifyLeaseReportTransaction(row) === 'rent' ? matchReportLease(row.description, row.event_date, leases) : undefined;
      if (lease) {
        add(lease.property, Number(row.amount), 1);
      } else {
        unmatched = sumMoney([unmatched, Number(row.amount)]);
        unmatchedCount += 1;
      }
    }

    const ranked = [...properties.values()]
      .map((entry) => ({ ...entry, total: sumMoney(entry.amounts) }))
      .sort((a, b) => b.total - a.total || a.title.localeCompare(b.title, 'pt-BR'));
    if (!ranked.length) {
      const reason = unmatchedCount && !ownerId
        ? 'Há receitas no período, mas nenhuma pôde ser ligada a um contrato de locação (lançamentos sem vínculo com o contrato).'
        : undefined;
      return nothingFound(source, reason);
    }

    const shown = ranked.slice(0, args.limite);
    return found({
      source,
      total: ranked.length,
      truncated: ranked.length > shown.length,
      rowCount: shown.length,
      data: {
        receita_total_dos_imoveis_formatado: formatBRL(sumMoney(ranked.map((entry) => entry.total))),
        imoveis_com_receita: ranked.length,
        // Com filtro de proprietário, o que sobra sem vínculo não é dele: não entra na conta.
        ...(ownerId ? {} : { receitas_nao_ligadas_a_contrato_formatado: formatBRL(unmatched), lancamentos_nao_ligados: unmatchedCount }),
        aviso: 'Só entram receitas ligadas a um contrato de locação (pelo vínculo do lançamento ou, nos antigos, pela descrição que cita o contrato ou o imóvel).',
        itens: shown.map((entry) => ({
          imovel: refs.tag('property', entry.id, entry.title),
          receita_formatado: formatBRL(entry.total),
          lancamentos: entry.entries,
        })),
      },
      block: {
        kind: 'table',
        title: 'Receita por imóvel',
        total: ranked.length,
        truncated: ranked.length > shown.length,
        columns: [
          { key: 'imovel', label: 'Imóvel', format: 'text' },
          { key: 'lancamentos', label: 'Lançamentos', format: 'number' },
          { key: 'receita', label: 'Receita', format: 'currency' },
        ],
        rows: shown.map((entry) => ({
          id: entry.id,
          href: propertyHref(entry.id),
          cells: { imovel: entry.title, lancamentos: entry.entries, receita: entry.total },
        })),
      },
      charts: [rankingChart({
        title: 'Receita por imóvel',
        subtitle: periodTitle(args.de, args.ate),
        valueName: 'Receita',
        tone: 'income',
        items: ranked.map((entry) => ({ label: entry.title, value: entry.total })),
      })],
    });
  },
});
