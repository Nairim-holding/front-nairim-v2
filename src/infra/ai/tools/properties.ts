/**
 * `listar_imoveis`, `patrimonio_imoveis` e `detalhe_imovel`: o que a diretoria
 * pergunta sobre a carteira — quais imóveis, quanto valem, quanto é o IPTU e
 * quanto vai para a imobiliária.
 *
 * Nomes, endereços e textos do cadastro aparecem só na tela; o modelo recebe
 * referências (`[IMV-3]`, `[IMB-1]`) e valores.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { formatBRL, formatDateBR, formatPercentBR, isoDate, sumMoney } from '@/core/ai/format';
import type { ToolOutcome } from '@/core/ai/ports';
import type { DataColumn, DataRow, SourceRef } from '@/core/ai/types';
import {
  byTitle, loadProperties, matchProperties, PROPERTY_STATUS_LABEL, propertyHref,
  type PropertyRecord, type PropertyStatusKey,
} from './property-data';
import {
  BOOLEAN, dateArg, defineTool, enumOf, found, idFromRef, INTEGER, limitArg, nothingFound, nullable,
  parameters, refArg, STRING, ToolInputError, type ExtraBlock, type ToolContext,
} from './shared';

const SITUATION = { DISPONIVEL: 'AVAILABLE', OCUPADO: 'OCCUPIED', VENDIDO: 'SOLD' } as const;
const SITUATION_PLURAL: Record<PropertyStatusKey, string> = { AVAILABLE: 'disponíveis', OCCUPIED: 'ocupados', SOLD: 'vendidos' };
const ORDER_LABEL = {
  nome: 'nome',
  data_compra: 'data de compra, da mais recente para a mais antiga',
  valor_compra: 'valor de compra, do maior para o menor',
  area: 'área total, da maior para a menor',
  vacancia: 'vagos há mais tempo primeiro',
} as const;
const MAX_MATCHES = 10;

const optional = (value: number | null, format: (value: number) => string) => (value === null ? null : format(value));

/** Dias desde que o imóvel ficou vago (null se não está vago ou nunca teve contrato). */
export const daysVacant = (property: Pick<PropertyRecord, 'vacantSince'>, today: Date): number | null =>
  (property.vacantSince ? Math.max(0, Math.round((today.getTime() - property.vacantSince.getTime()) / 86_400_000)) : null);
const squareMeters = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} m²`;

/** Maior primeiro; quem não tem o dado vai para o fim. */
const descending = (a: number | null | undefined, b: number | null | undefined) =>
  (a == null ? (b == null ? 0 : 1) : b == null ? -1 : b - a);

// ─── listar_imoveis ──────────────────────────────────────────────────────────

export const propertyListTool = defineTool({
  name: 'listar_imoveis',
  description: 'Lista imóveis um a um, com situação, proprietário, data e valor de compra, quartos, garagem, área e, nos vagos, desde quando estão vagos. Use para "quais imóveis estão vagos/disponíveis", "há quanto tempo está vago", ocupados ou vendidos, o ÚLTIMO imóvel comprado, comprados num período, os de maior valor, os de maior área, os que têm garagem ou N quartos, e os de um proprietário. Para só contar ou ver a ocupação, use o resumo da carteira.',
  parameters: parameters({
    situacao: nullable(enumOf('DISPONIVEL', 'OCUPADO', 'VENDIDO'), 'DISPONIVEL = vago hoje; null = todas'),
    proprietario_ref: nullable(STRING, 'Referência como PRO-1'),
    comprado_de: nullable(STRING, 'AAAA-MM-DD'),
    comprado_ate: nullable(STRING, 'AAAA-MM-DD'),
    quartos_minimo: nullable(INTEGER, 'Só imóveis com pelo menos tantos quartos'),
    com_garagem: nullable(BOOLEAN, 'true = só os que têm vaga de garagem; false = só os sem garagem'),
    ordenar_por: nullable(enumOf('nome', 'data_compra', 'valor_compra', 'area', 'vacancia'), 'data_compra, valor_compra e area: do maior para o menor (data_compra com limite 1 = último comprado); vacancia = vagos há mais tempo primeiro; null = nome'),
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20)'),
  }),
  schema: z.object({
    situacao: z.enum(['DISPONIVEL', 'OCUPADO', 'VENDIDO']).nullish(),
    proprietario_ref: refArg,
    comprado_de: dateArg.nullish(),
    comprado_ate: dateArg.nullish(),
    quartos_minimo: z.number().int().min(0).max(50).nullish(),
    com_garagem: z.boolean().nullish(),
    ordenar_por: z.enum(['nome', 'data_compra', 'valor_compra', 'area', 'vacancia']).nullish(),
    limite: limitArg,
  }).strict(),
  resources: ['properties'],
  progress: 'Consultando os imóveis',
  async execute(args, context) {
    const { refs, today } = context;
    if (args.comprado_de && args.comprado_ate && args.comprado_de > args.comprado_ate) {
      throw new ToolInputError('A data inicial é posterior à final.');
    }
    const ownerId = idFromRef(refs, args.proprietario_ref, 'owner');
    const status = args.situacao ? SITUATION[args.situacao] : null;
    const order = args.ordenar_por ?? 'nome';
    const from = args.comprado_de;
    const to = args.comprado_ate;

    const criteria = [
      status ? `imóveis ${SITUATION_PLURAL[status]}` : 'imóveis cadastrados',
      ownerId ? 'do proprietário indicado' : '',
      args.quartos_minimo ? `com ${args.quartos_minimo} quartos ou mais` : '',
      args.com_garagem === true ? 'com garagem' : args.com_garagem === false ? 'sem garagem' : '',
      from ? `comprados a partir de ${formatDateBR(from)}` : '',
      to ? `comprados até ${formatDateBR(to)}` : '',
      `ordem: ${ORDER_LABEL[order]}`,
    ].filter(Boolean).join(' · ');
    const source: SourceRef = { module: 'Imóveis', label: `Cadastro de ${criteria}`, href: '/dashboard/imoveis' };

    const list = (await loadProperties(context, { ownerId }))
      .filter((property) => !status || property.status === status)
      .filter((property) => !from || (property.purchaseDate !== null && isoDate(property.purchaseDate) >= from))
      .filter((property) => !to || (property.purchaseDate !== null && isoDate(property.purchaseDate) <= to))
      .filter((property) => !args.quartos_minimo || (property.bedrooms ?? 0) >= args.quartos_minimo)
      .filter((property) => args.com_garagem == null || ((property.garageSpaces ?? 0) > 0) === args.com_garagem)
      .sort((a, b) => {
        if (order === 'area') return descending(a.areaTotal, b.areaTotal) || byTitle(a, b);
        if (order === 'vacancia') return descending(daysVacant(a, today), daysVacant(b, today)) || byTitle(a, b);
        if (order === 'data_compra') return descending(a.purchaseDate?.getTime(), b.purchaseDate?.getTime()) || byTitle(a, b);
        if (order === 'valor_compra') return descending(a.purchaseValue, b.purchaseValue) || byTitle(a, b);
        return byTitle(a, b);
      });
    if (!list.length) return nothingFound(source);

    const shown = list.slice(0, args.limite);
    const withDate = list.filter((property) => property.purchaseDate !== null).length;
    const withValue = list.filter((property) => property.purchaseValue !== null);
    const warning = order === 'data_compra' && !withDate
      ? 'Nenhum dos imóveis encontrados tem data de compra cadastrada; a ordem abaixo é pelo nome.'
      : order === 'valor_compra' && !withValue.length
        ? 'Nenhum dos imóveis encontrados tem valor de compra cadastrado; a ordem abaixo é pelo nome.'
        : null;

    const columns: DataColumn[] = [
      { key: 'imovel', label: 'Imóvel', format: 'text' },
      { key: 'endereco', label: 'Endereço', format: 'text' },
      { key: 'proprietario', label: 'Proprietário', format: 'text' },
      { key: 'situacao', label: 'Situação', format: 'text' },
      ...(status === 'AVAILABLE' || order === 'vacancia' ? [{ key: 'vago_desde', label: 'Vago desde', format: 'date' as const }] : []),
      { key: 'quartos', label: 'Quartos', format: 'number' },
      { key: 'vagas', label: 'Vagas', format: 'number' },
      { key: 'area', label: 'Área (m²)', format: 'number' },
      { key: 'compra', label: 'Compra', format: 'date' },
      { key: 'valor_compra', label: 'Valor de compra', format: 'currency' },
    ];
    const rows: DataRow[] = shown.map((property) => ({
      id: property.id,
      href: propertyHref(property.id),
      cells: {
        imovel: property.title,
        endereco: property.address || null,
        proprietario: property.ownerName,
        situacao: PROPERTY_STATUS_LABEL[property.status],
        vago_desde: property.vacantSince ? isoDate(property.vacantSince) : null,
        quartos: property.bedrooms,
        vagas: property.garageSpaces,
        area: property.areaTotal,
        compra: property.purchaseDate ? isoDate(property.purchaseDate) : null,
        valor_compra: property.purchaseValue,
      },
    }));

    return found({
      source,
      total: list.length,
      truncated: list.length > shown.length,
      rowCount: shown.length,
      data: {
        sem_data_de_compra: list.length - withDate,
        sem_valor_de_compra: list.length - withValue.length,
        soma_area_total: squareMeters(list.reduce((sum, property) => sum + (property.areaTotal ?? 0), 0)),
        soma_area_construida: squareMeters(list.reduce((sum, property) => sum + (property.areaBuilt ?? 0), 0)),
        ...(withValue.length ? { soma_valor_de_compra_formatado: formatBRL(sumMoney(withValue.map((property) => property.purchaseValue ?? 0))) } : {}),
        ...(warning ? { aviso: warning } : {}),
        itens: shown.map((property) => ({
          ref: refs.tag('property', property.id, property.title),
          proprietario: property.ownerId ? refs.tag('owner', property.ownerId, property.ownerName ?? '') : null,
          situacao: PROPERTY_STATUS_LABEL[property.status],
          quartos: property.bedrooms,
          banheiros: property.bathrooms,
          vagas_de_garagem: property.garageSpaces,
          area_total: optional(property.areaTotal, squareMeters),
          area_construida: optional(property.areaBuilt, squareMeters),
          mobiliado: property.furnished,
          ...(property.status === 'AVAILABLE' ? {
            vago_desde: property.vacantSince ? formatDateBR(property.vacantSince) : null,
            dias_vago: daysVacant(property, today),
            ...(property.vacantSince ? {} : { observacao_vacancia: 'Sem contrato anterior registrado.' }),
          } : {}),
          data_da_compra: property.purchaseDate ? formatDateBR(property.purchaseDate) : null,
          valor_de_compra_formatado: optional(property.purchaseValue, formatBRL),
        })),
      },
      block: { kind: 'table', title: 'Imóveis', total: list.length, truncated: list.length > shown.length, columns, rows },
    });
  },
});

// ─── patrimonio_imoveis ──────────────────────────────────────────────────────

const STATUS_ORDER: PropertyStatusKey[] = ['OCCUPIED', 'AVAILABLE', 'SOLD'];

export const portfolioValueTool = defineTool({
  name: 'patrimonio_imoveis',
  description: 'Patrimônio em imóveis: soma do valor de compra e do valor venal cadastrados, com quantos imóveis ficaram sem valor. Por padrão não conta imóveis já vendidos. Use para "qual o valor do meu patrimônio", "quanto valem os imóveis".',
  parameters: parameters({
    incluir_vendidos: nullable(BOOLEAN, 'true = inclui os já vendidos; null = não inclui'),
    proprietario_ref: nullable(STRING, 'Referência como PRO-1'),
  }),
  schema: z.object({
    incluir_vendidos: z.boolean().nullish(),
    proprietario_ref: refArg,
  }).strict(),
  resources: ['properties'],
  progress: 'Somando o valor dos imóveis',
  async execute(args, context) {
    const ownerId = idFromRef(context.refs, args.proprietario_ref, 'owner');
    const includeSold = args.incluir_vendidos === true;
    const source: SourceRef = {
      module: 'Imóveis',
      label: `Valor de compra e valor venal dos imóveis ${includeSold ? 'cadastrados' : 'não vendidos'}${ownerId ? ' do proprietário indicado' : ''}`,
      href: '/dashboard/imoveis',
    };

    const considered = (await loadProperties(context, { ownerId })).filter((property) => includeSold || property.status !== 'SOLD');
    if (!considered.length) return nothingFound(source);

    const purchase = considered.filter((property) => property.purchaseValue !== null);
    const assessed = considered.filter((property) => property.assessedValue !== null);
    const purchaseTotal = sumMoney(purchase.map((property) => property.purchaseValue ?? 0));
    const assessedTotal = sumMoney(assessed.map((property) => property.assessedValue ?? 0));
    const withoutPurchase = considered.length - purchase.length;
    const withoutAssessed = considered.length - assessed.length;

    const bySituation = STATUS_ORDER
      .map((status) => {
        const group = considered.filter((property) => property.status === status);
        const valued = group.filter((property) => property.purchaseValue !== null);
        return {
          situacao: PROPERTY_STATUS_LABEL[status],
          imoveis: group.length,
          valor_de_compra_formatado: formatBRL(sumMoney(valued.map((property) => property.purchaseValue ?? 0))),
        };
      })
      .filter((group) => group.imoveis > 0);

    return found({
      source,
      total: considered.length,
      rowCount: considered.length,
      data: {
        imoveis_considerados: considered.length,
        patrimonio_valor_de_compra_formatado: formatBRL(purchaseTotal),
        patrimonio_valor_venal_formatado: formatBRL(assessedTotal),
        imoveis_sem_valor_de_compra: withoutPurchase,
        imoveis_sem_valor_venal: withoutAssessed,
        por_situacao: bySituation,
        observacao: 'As somas incluem só os imóveis que têm o valor cadastrado.',
      },
      block: {
        kind: 'metrics',
        title: 'Patrimônio em imóveis',
        metrics: [
          { label: 'Imóveis considerados', value: considered.length, format: 'number' },
          { label: 'Valor de compra', value: purchaseTotal, format: 'currency' },
          { label: 'Valor venal', value: assessedTotal, format: 'currency' },
          { label: 'Sem valor de compra', value: withoutPurchase, format: 'number' },
          { label: 'Sem valor venal', value: withoutAssessed, format: 'number' },
        ],
      },
    });
  },
});

// ─── detalhe_imovel ──────────────────────────────────────────────────────────

const CONDITION_LABEL = {
  IN_FULL_15_DISCOUNT: 'Cota única (15% de desconto)',
  SECOND_INSTALLMENT_10_DISCOUNT: '1ª parcela e 2ª cota (10% de desconto)',
  INSTALLMENTS: 'Parcelado',
} as const;

interface IptuPayment {
  description: string;
  amount: number;
  due: string | null;
}

interface IptuRow {
  year: number;
  property_tax: unknown;
  payment_condition: keyof typeof CONDITION_LABEL | null;
  property_tax_cash: unknown;
  property_tax_cash_due_date: Date | null;
  property_tax_first_installment: unknown;
  property_tax_first_installment_due_date: Date | null;
  property_tax_second_installment: unknown;
  property_tax_second_installment_due_date: Date | null;
  iptu_installments: unknown;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;

/** Valores do IPTU de um ano, na forma de pagamento escolhida. */
export function iptuPayments(row: IptuRow): IptuPayment[] {
  const payments: IptuPayment[] = [];
  const add = (description: string, amount: unknown, due: Date | string | null) => {
    if (amount === null || amount === undefined) return;
    const value = Number(amount);
    if (!Number.isFinite(value)) return;
    payments.push({ description, amount: value, due: due instanceof Date ? isoDate(due) : due });
  };

  if (row.payment_condition === 'INSTALLMENTS') {
    const installments = Array.isArray(row.iptu_installments) ? row.iptu_installments : [];
    installments.forEach((item, index) => {
      const entry = (item ?? {}) as { due_date?: unknown; value?: unknown };
      const due = typeof entry.due_date === 'string' && ISO_DAY.test(entry.due_date) ? entry.due_date.slice(0, 10) : null;
      add(`Parcela ${index + 1}`, entry.value, due);
    });
  } else {
    add('Cota única', row.property_tax_cash, row.property_tax_cash_due_date);
    add('1ª parcela', row.property_tax_first_installment, row.property_tax_first_installment_due_date);
    add('2ª cota (10% de desconto)', row.property_tax_second_installment, row.property_tax_second_installment_due_date);
  }
  return payments;
}

/** Comissão mensal da imobiliária: o valor gravado no contrato ou, sem ele, o percentual sobre o aluguel. */
export function monthlyCommission(rent: number, percent: number | null, recorded: number | null): number | null {
  if (recorded !== null && recorded > 0) return recorded;
  if (percent !== null && percent > 0) return Math.round(rent * percent) / 100;
  return null;
}

const asNumber = (value: unknown) => (value === null || value === undefined ? null : Number(value));
const MAX_IPTU_YEARS = 3;
const MAX_LEASES = 5;

export function matchesOutcome(matches: PropertyRecord[], source: SourceRef, context: ToolContext): ToolOutcome {
  const shown = matches.slice(0, MAX_MATCHES);
  return found({
    source,
    total: matches.length,
    truncated: matches.length > shown.length,
    rowCount: shown.length,
    data: {
      varios_imoveis: true,
      instrucao: 'Há mais de um imóvel com esse nome ou endereço. Peça ao usuário para dizer qual deles (a tabela mostra os endereços).',
      encontrados: shown.map((property) => ({
        ref: context.refs.tag('property', property.id, property.title),
        situacao: PROPERTY_STATUS_LABEL[property.status],
      })),
    },
    block: {
      kind: 'table',
      title: 'Imóveis encontrados',
      total: matches.length,
      truncated: matches.length > shown.length,
      columns: [
        { key: 'imovel', label: 'Imóvel', format: 'text' },
        { key: 'endereco', label: 'Endereço', format: 'text' },
        { key: 'situacao', label: 'Situação', format: 'text' },
      ],
      rows: shown.map((property) => ({
        id: property.id,
        href: propertyHref(property.id),
        cells: { imovel: property.title, endereco: property.address || null, situacao: PROPERTY_STATUS_LABEL[property.status] },
      })),
    },
  });
}

export const propertyDetailTool = defineTool({
  name: 'detalhe_imovel',
  description: 'Ficha de UM imóvel: valor de compra, valor venal, condomínio, IPTU (valor base e como foi pago em cada ano) e, nos contratos, aluguel, comissão da imobiliária (percentual e valor mensal) e qual é a imobiliária. Use para IPTU de um imóvel, repasse/comissão para a imobiliária e valores de um imóvel específico. Informe a referência (se já tiver) ou um trecho do endereço ou do nome.',
  parameters: parameters({
    imovel_ref: nullable(STRING, 'Referência como IMV-4, se já conhecida'),
    busca: nullable(STRING, 'Trecho do endereço ou nome, ex.: "Rua Alemanha, 280". Use quando não houver referência'),
  }),
  schema: z.object({
    imovel_ref: refArg,
    busca: z.string().trim().min(2).max(80).nullish(),
  }).strict().refine((args) => Boolean(args.imovel_ref || args.busca), { message: 'Informe a referência do imóvel ou um trecho do endereço.' }),
  resources: ['properties'],
  progress: 'Consultando a ficha do imóvel',
  async execute(args, context) {
    const { db, companyId, today, refs, can } = context;

    // 1. Qual imóvel: pela referência da conversa ou pela busca no nome/endereço.
    let record: PropertyRecord | undefined;
    const propertyId = idFromRef(refs, args.imovel_ref, 'property');
    if (propertyId) {
      record = (await loadProperties(context, { id: propertyId }))[0];
    } else {
      const term = args.busca ?? '';
      const matches = matchProperties(await loadProperties(context), term);
      const lookup: SourceRef = { module: 'Imóveis', label: `Cadastro de imóveis com "${term}" no nome ou endereço`, href: '/dashboard/imoveis' };
      if (matches.length > 1) return matchesOutcome(matches, lookup, context);
      record = matches[0];
      if (!record) return nothingFound(lookup);
    }
    if (!record) return nothingFound({ module: 'Imóveis', label: 'Imóvel indicado', href: '/dashboard/imoveis' });

    // 2. Valores, IPTU e imobiliária do imóvel.
    const detail = await db.property.findFirst({
      where: { id: record.id, company_id: companyId, deleted_at: null },
      select: {
        agency: { select: { id: true, trade_name: true, commission_percentage: true } },
        values: {
          where: { deleted_at: null },
          orderBy: { created_at: 'desc' },
          take: 1,
          select: { rental_value: true, condo_fee: true, property_tax: true },
        },
        iptus: {
          where: { deleted_at: null },
          orderBy: [{ year: 'desc' }, { created_at: 'desc' }],
          take: 12,
          select: {
            year: true, property_tax: true, payment_condition: true,
            property_tax_cash: true, property_tax_cash_due_date: true,
            property_tax_first_installment: true, property_tax_first_installment_due_date: true,
            property_tax_second_installment: true, property_tax_second_installment_due_date: true,
            iptu_installments: true,
          },
        },
      },
    });
    if (!detail) return nothingFound({ module: 'Imóveis', label: 'Imóvel indicado', href: '/dashboard/imoveis' });

    const seesLeases = can('leases');
    const leases = seesLeases
      ? await db.lease.findMany({
        where: { company_id: companyId, property_id: record.id, deleted_at: null, status: { not: 'CANCELED' } },
        orderBy: [{ end_date: 'desc' }, { id: 'asc' }],
        take: MAX_LEASES,
        select: {
          id: true, contract_number: true, start_date: true, end_date: true, rent_amount: true,
          commission_amount: true, agency_commission: true,
          agency: { select: { id: true, trade_name: true } },
          tenant: { select: { id: true, name: true } },
        },
      })
      : [];

    const value = detail.values[0];
    const baseTax = asNumber(value?.property_tax);
    const condoFee = asNumber(value?.condo_fee);
    const rentalValue = asNumber(value?.rental_value);

    // IPTU: os anos mais recentes, com a forma de pagamento de cada lançamento.
    const years = [...new Set(detail.iptus.map((row) => row.year))].slice(0, MAX_IPTU_YEARS);
    const iptuRows = detail.iptus.filter((row) => years.includes(row.year)).map((row) => ({ row, payments: iptuPayments(row) }));

    // Contratos: comissão calculada como a conciliação de créditos do sistema.
    const contracts = leases.map((lease) => {
      const rent = Number(lease.rent_amount);
      const percent = asNumber(lease.agency_commission);
      return {
        lease,
        rent,
        percent,
        commission: monthlyCommission(rent, percent, asNumber(lease.commission_amount)),
        current: lease.start_date <= today && lease.end_date >= today,
      };
    });

    const base: SourceRef = { module: 'Imóveis', label: 'Ficha do imóvel indicado', href: propertyHref(record.id) };
    const iptuSource: SourceRef = { module: 'Imóveis', label: 'IPTU cadastrado no imóvel', href: propertyHref(record.id) };
    const leaseSource: SourceRef = { module: 'Locações', label: 'Contratos do imóvel: aluguel e comissão da imobiliária', href: '/dashboard/locacoes' };

    // 3. Telas.
    const blocks: ExtraBlock[] = [];
    const metrics = [
      { label: 'Valor de compra', value: record.purchaseValue, format: 'currency' as const },
      { label: 'Valor venal', value: record.assessedValue, format: 'currency' as const },
      { label: 'Condomínio', value: condoFee, format: 'currency' as const },
      { label: 'IPTU (base de referência)', value: baseTax, format: 'currency' as const },
      { label: 'Aluguel cadastrado', value: rentalValue, format: 'currency' as const },
    ].flatMap((metric) => (metric.value === null ? [] : [{ ...metric, value: metric.value }]));
    if (metrics.length) blocks.push({ kind: 'metrics', title: 'Valores do imóvel', metrics, source: base });

    if (iptuRows.length) {
      blocks.push({
        kind: 'table',
        title: 'IPTU',
        total: iptuRows.reduce((sum, item) => sum + Math.max(item.payments.length, 1), 0),
        truncated: false,
        columns: [
          { key: 'ano', label: 'Ano', format: 'text' },
          { key: 'forma', label: 'Forma de pagamento', format: 'text' },
          { key: 'parcela', label: 'Parcela', format: 'text' },
          { key: 'valor', label: 'Valor', format: 'currency' },
          { key: 'vencimento', label: 'Vencimento', format: 'date' },
        ],
        rows: iptuRows.flatMap(({ row, payments }, index): DataRow[] => {
          const forma = row.payment_condition ? CONDITION_LABEL[row.payment_condition] : null;
          if (!payments.length) {
            return [{ id: `iptu-${index}`, cells: { ano: String(row.year), forma, parcela: null, valor: asNumber(row.property_tax), vencimento: null } }];
          }
          return payments.map((payment, position) => ({
            id: `iptu-${index}-${position}`,
            cells: { ano: String(row.year), forma, parcela: payment.description, valor: payment.amount, vencimento: payment.due },
          }));
        }),
        source: iptuSource,
      });
    }

    if (contracts.length) {
      blocks.push({
        kind: 'table',
        title: 'Contratos e comissão da imobiliária',
        total: contracts.length,
        truncated: false,
        columns: [
          { key: 'contrato', label: 'Contrato', format: 'text' },
          { key: 'inquilino', label: 'Inquilino', format: 'text' },
          { key: 'imobiliaria', label: 'Imobiliária', format: 'text' },
          { key: 'aluguel', label: 'Aluguel', format: 'currency' },
          { key: 'comissao_pct', label: 'Comissão (%)', format: 'percent' },
          { key: 'comissao_valor', label: 'Comissão mensal', format: 'currency' },
          { key: 'termino', label: 'Término', format: 'date' },
        ],
        rows: contracts.map(({ lease, rent, percent, commission }) => ({
          id: lease.id,
          href: `/dashboard/locacoes/visualizar/${lease.id}`,
          cells: {
            contrato: lease.contract_number,
            inquilino: lease.tenant.name,
            imobiliaria: lease.agency?.trade_name ?? null,
            aluguel: rent,
            comissao_pct: percent,
            comissao_valor: commission,
            termino: isoDate(lease.end_date),
          },
        })),
        source: leaseSource,
      });
    }
    if (!blocks.length) {
      return nothingFound(base, 'O imóvel não tem valores, IPTU nem contratos cadastrados.');
    }

    // 4. O que o modelo recebe: só referências e valores.
    const agency = detail.agency;
    const defaultPercent = asNumber(agency?.commission_percentage);
    const [first, ...rest] = blocks;
    return found({
      source: base,
      total: 1,
      rowCount: 1,
      data: {
        imovel: refs.tag('property', record.id, record.title),
        proprietario: record.ownerId ? refs.tag('owner', record.ownerId, record.ownerName ?? '') : null,
        situacao: PROPERTY_STATUS_LABEL[record.status],
        quartos: record.bedrooms,
        banheiros: record.bathrooms,
        vagas_de_garagem: record.garageSpaces,
        area_total: optional(record.areaTotal, squareMeters),
        area_construida: optional(record.areaBuilt, squareMeters),
        mobiliado: record.furnished,
        ...(record.status === 'AVAILABLE' ? { vago_desde: record.vacantSince ? formatDateBR(record.vacantSince) : null, dias_vago: daysVacant(record, today) } : {}),
        data_da_compra: record.purchaseDate ? formatDateBR(record.purchaseDate) : null,
        valor_de_compra_formatado: optional(record.purchaseValue, formatBRL),
        valor_venal_formatado: optional(record.assessedValue, formatBRL),
        condominio_formatado: optional(condoFee, formatBRL),
        aluguel_cadastrado_formatado: optional(rentalValue, formatBRL),
        iptu: {
          valor_base_de_referencia_formatado: baseTax && baseTax > 0 ? formatBRL(baseTax) : null,
          anos: iptuRows.map(({ row, payments }) => ({
            ano: row.year,
            valor_base_do_ano_formatado: optional(asNumber(row.property_tax), formatBRL),
            forma_de_pagamento: row.payment_condition ? CONDITION_LABEL[row.payment_condition] : null,
            pagamentos: payments.map((payment) => ({
              descricao: payment.description,
              valor_formatado: formatBRL(payment.amount),
              vencimento: payment.due ? formatDateBR(payment.due) : null,
            })),
          })),
          ...(iptuRows.length || (baseTax && baseTax > 0) ? {} : { aviso: 'Não há IPTU cadastrado para este imóvel.' }),
        },
        imobiliaria_do_imovel: agency
          ? {
            imobiliaria: refs.tag('agency', agency.id, agency.trade_name),
            comissao_padrao_formatado: optional(defaultPercent, formatPercentBR),
          }
          : null,
        contratos: seesLeases
          ? contracts.map(({ lease, rent, percent, commission, current }) => ({
            ref: refs.tag('lease', lease.id, `contrato ${lease.contract_number}`),
            vigente: current,
            inquilino: refs.tag('tenant', lease.tenant.id, lease.tenant.name),
            imobiliaria: lease.agency ? refs.tag('agency', lease.agency.id, lease.agency.trade_name) : null,
            aluguel_formatado: formatBRL(rent),
            comissao_percentual_formatado: optional(percent, formatPercentBR),
            comissao_mensal_formatado: optional(commission, formatBRL),
            inicio: formatDateBR(lease.start_date),
            termino: formatDateBR(lease.end_date),
          }))
          : 'sem_permissao_em_locacoes',
        ...(!seesLeases ? { aviso: 'O usuário não tem acesso a Locações: comissão e imobiliária dos contratos não foram consultadas.' } : {}),
      },
      block: first,
      extraBlocks: rest,
    });
  },
});
