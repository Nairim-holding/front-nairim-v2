/**
 * `vencimentos_iptu`: parcelas de IPTU que vencem num período, de todos os
 * imóveis (ou de um). Lê o cadastro de IPTU do imóvel e usa a mesma leitura de
 * parcelas da ficha do imóvel.
 *
 * O cadastro guarda valores e datas, não a baixa: a ferramenta avisa que não
 * sabe se a parcela foi paga.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { formatBRL, formatDateBR, sumMoney } from '@/core/ai/format';
import { iptuPayments } from './properties';
import { propertyHref } from './property-data';
import {
  assertPeriod, assertScan, dateArg, defineTool, found, idFromRef, limitArg, MAX_SCAN_ROWS,
  nothingFound, nullable, parameters, refArg, STRING, INTEGER,
} from './shared';

export const iptuDueTool = defineTool({
  name: 'vencimentos_iptu',
  description: 'Parcelas de IPTU que vencem num período (cota única, parcelas), de todos os imóveis ou de um só, com data e valor, e o total a pagar. Use para "quais IPTUs vencem este mês", "quanto vou pagar de IPTU nos próximos 60 dias". O cadastro não diz se a parcela foi paga. Para o IPTU de UM imóvel (valor e como foi pago), use a ficha do imóvel.',
  parameters: parameters({
    de: { type: 'string', description: 'AAAA-MM-DD (início do período de vencimento)' },
    ate: { type: 'string', description: 'AAAA-MM-DD (fim do período de vencimento)' },
    imovel_ref: nullable(STRING, 'Só deste imóvel (referência como IMV-4)'),
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20)'),
  }),
  schema: z.object({
    de: dateArg,
    ate: dateArg,
    imovel_ref: refArg,
    limite: limitArg,
  }).strict(),
  resources: ['properties'],
  progress: 'Consultando vencimentos de IPTU',
  async execute(args, { db, companyId, refs }) {
    assertPeriod(args.de, args.ate);
    const propertyId = idFromRef(refs, args.imovel_ref, 'property');
    const source = {
      module: 'Imóveis',
      label: `Vencimentos de IPTU de ${formatDateBR(args.de)} a ${formatDateBR(args.ate)}${propertyId ? ' · do imóvel indicado' : ''}`,
      href: '/dashboard/imoveis',
    };

    const rows = await db.propertyIptu.findMany({
      where: {
        deleted_at: null,
        // Parcelas de um ano podem vencer no ano seguinte: lê um ano antes e confere a data de cada uma.
        year: { gte: Number(args.de.slice(0, 4)) - 1, lte: Number(args.ate.slice(0, 4)) },
        property: { company_id: companyId, deleted_at: null, ...(propertyId ? { id: propertyId } : {}) },
      },
      select: {
        year: true, property_tax: true, payment_condition: true, property_tax_cash: true, property_tax_cash_due_date: true,
        property_tax_first_installment: true, property_tax_first_installment_due_date: true,
        property_tax_second_installment: true, property_tax_second_installment_due_date: true, iptu_installments: true,
        property: { select: { id: true, title: true } },
      },
      take: MAX_SCAN_ROWS,
    });
    assertScan(rows);

    const due = rows
      .flatMap((row) => iptuPayments(row).map((payment) => ({ ...payment, year: row.year, property: row.property })))
      .filter((payment) => payment.due !== null && payment.due >= args.de && payment.due <= args.ate)
      .sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '') || a.property.title.localeCompare(b.property.title, 'pt-BR'));
    if (!due.length) {
      return nothingFound(source, 'Nenhuma parcela de IPTU cadastrada vence nesse período. O cadastro pode estar sem as datas de vencimento.');
    }

    const shown = due.slice(0, args.limite);
    const total = sumMoney(due.map((payment) => payment.amount));
    return found({
      source,
      total: due.length,
      truncated: due.length > shown.length,
      rowCount: shown.length,
      data: {
        total_a_pagar_formatado: formatBRL(total),
        quantidade_de_parcelas: due.length,
        imoveis_com_vencimento: new Set(due.map((payment) => payment.property.id)).size,
        aviso: 'O cadastro de IPTU guarda valores e datas, mas não registra se a parcela já foi paga.',
        itens: shown.map((payment) => ({
          imovel: refs.tag('property', payment.property.id, payment.property.title),
          ano_do_iptu: payment.year,
          parcela: payment.description,
          vencimento: formatDateBR(payment.due ?? ''),
          valor_formatado: formatBRL(payment.amount),
        })),
      },
      block: {
        kind: 'table',
        title: 'Vencimentos de IPTU',
        total: due.length,
        truncated: due.length > shown.length,
        columns: [
          { key: 'imovel', label: 'Imóvel', format: 'text' },
          { key: 'ano', label: 'IPTU de', format: 'text' },
          { key: 'parcela', label: 'Parcela', format: 'text' },
          { key: 'vencimento', label: 'Vencimento', format: 'date' },
          { key: 'valor', label: 'Valor', format: 'currency' },
        ],
        rows: shown.map((payment, index) => ({
          id: `${payment.property.id}-${payment.year}-${index}`,
          href: propertyHref(payment.property.id),
          cells: {
            imovel: payment.property.title,
            ano: String(payment.year),
            parcela: payment.description,
            vencimento: payment.due,
            valor: payment.amount,
          },
        })),
      },
    });
  },
});
