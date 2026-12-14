/**
 * `resumo_financeiro` e `listar_lancamentos`. Regime de caixa (Data Efetiva),
 * sem transferências — as mesmas regras dos Relatórios.
 *
 * A descrição dos lançamentos é texto livre (pode ter nomes e instruções
 * escondidas): vai para a tabela na tela e NUNCA para o modelo.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { monthsInPeriod } from '@/core/ai/calc';
import { formatBRL, formatDateBR, isoDate } from '@/core/ai/format';
import type { Prisma } from '@/generated/prisma/client';
import { PrismaFinancialReportsRepository } from '@/infra/repositories/prisma-financial-reports-repository';
import { parseLocalDate } from '@/shared/utils/date-utils';
import {
  assertPeriod, BOOLEAN, dateArg, defineTool, enumOf, found, idFromRef, INTEGER, limitArg, matchCategories,
  MAX_SCAN_ROWS, nothingFound, nullable, parameters, refArg, STRING, ToolLimitError, unknownCategory,
} from './shared';
import { allOf, propertyByCenter, resolveScope, SCOPE_PARAMETERS, scopeSchema } from './transaction-scope';

/** Até 20 anos: "quanto já gastei nesse imóvel" não cabe em 24 meses. O volume é limitado por linhas. */
const MAX_MONTHS = 240;
const MAX_GROUPS = 15;
const STATUS_FIELDS = { INCOME: ['receitas_recebidas', 'receitas_a_receber'], EXPENSE: ['despesas_pagas', 'despesas_a_pagar'] } as const;

/** Parte do total (em centavos) já paga ou recebida e parte ainda prevista; só quando há algo previsto. */
function splitByStatus(types: ('INCOME' | 'EXPENSE')[], totals: Record<'INCOME' | 'EXPENSE', number>, settled: number[] | null) {
  return Object.fromEntries(types.flatMap((type, index) => {
    const pending = settled ? totals[type] - settled[index] : 0;
    if (!settled || !pending) return [];
    const [done, open] = STATUS_FIELDS[type];
    return [[`${done}_formatado`, formatBRL(settled[index] / 100)], [`${open}_formatado`, formatBRL(pending / 100)]];
  }));
}
const TYPE_LABEL = { INCOME: 'Receita', EXPENSE: 'Despesa' } as const;
type Type = keyof typeof TYPE_LABEL;

const typesOf = (tipo: 'RECEITA' | 'DESPESA' | 'AMBOS' | null | undefined): Type[] =>
  tipo === 'RECEITA' ? ['INCOME'] : tipo === 'DESPESA' ? ['EXPENSE'] : ['INCOME', 'EXPENSE'];

const periodLabel = (from: string, to: string) => `${formatDateBR(from)} a ${formatDateBR(to)}`;
const quoted = (names: string[]) => names.slice(0, 3).map((name) => `"${name}"`).join(', ') + (names.length > 3 ? '…' : '');
const toCents = (value: number) => Math.round(value * 100);
const GROUP_FIELD = { categoria: 'category', subcategoria: 'subcategory', centro: 'center', imovel: 'center', fornecedor: 'contact', mes: 'day' } as const;
const GROUP_LABEL = { categoria: 'Categoria', subcategoria: 'Subcategoria', centro: 'Centro', imovel: 'Imóvel', fornecedor: 'Fornecedor', mes: 'Mês' } as const;

export const financialSummaryTool = defineTool({
  name: 'resumo_financeiro',
  description: 'Totais de receitas, despesas e resultado num período, agrupados por categoria, subcategoria, centro, imóvel, fornecedor ou mês ("qual imóvel gastou ou rendeu mais" = imovel). Use para qualquer gasto ou receita lançada, inclusive de um imóvel: "quanto gastei com manutenção no imóvel X" é categoria "manutenção" + imovel_ref (ou centro). Também "quanto gastei com o fornecedor X" (busque o fornecedor e passe fornecedor_ref), "quanto recebi", "quanto gastei", aluguéis recebidos, resultado do mês. REALIZADO = pago/recebido; PREVISTO = pendente. Já devolve a média mensal do período (media_mensal_*): use-a para "qual a média".',
  parameters: parameters({
    de: { type: 'string', description: 'AAAA-MM-DD' },
    ate: { type: 'string', description: 'AAAA-MM-DD' },
    tipo: nullable(enumOf('RECEITA', 'DESPESA', 'AMBOS'), 'null = AMBOS'),
    situacao: nullable(enumOf('REALIZADO', 'PREVISTO', 'TODOS'), 'null = TODOS'),
    agrupar_por: nullable(enumOf('categoria', 'subcategoria', 'centro', 'imovel', 'fornecedor', 'mes'), 'null = categoria'),
    categoria: nullable(STRING, 'Nome da categoria ou subcategoria, completo, como a pessoa disse, ex.: "manutenção de imóveis"'),
    fornecedor_ref: nullable(STRING, 'Só os lançamentos deste fornecedor (referência como FOR-1, obtida pela busca de cadastro)'),
    ...SCOPE_PARAMETERS,
  }),
  schema: z.object({
    de: dateArg,
    ate: dateArg,
    tipo: z.enum(['RECEITA', 'DESPESA', 'AMBOS']).nullish(),
    situacao: z.enum(['REALIZADO', 'PREVISTO', 'TODOS']).nullish(),
    agrupar_por: z.enum(['categoria', 'subcategoria', 'centro', 'imovel', 'fornecedor', 'mes']).nullish(),
    categoria: z.string().trim().min(2).max(60).nullish(),
    fornecedor_ref: refArg,
    ...scopeSchema,
  }).strict(),
  resources: ['financial-reports'],
  progress: 'Consultando o financeiro',
  async execute(args, context) {
    const { db, companyId, refs } = context;
    assertPeriod(args.de, args.ate, MAX_MONTHS);
    const scope = await resolveScope(args, context);
    const supplierId = idFromRef(refs, args.fornecedor_ref, 'supplier');
    const types = typesOf(args.tipo);
    const status = args.situacao === 'REALIZADO' ? 'COMPLETED' : args.situacao === 'PREVISTO' ? 'PENDING' : undefined;
    const groupBy = args.agrupar_por ?? 'categoria';
    const match = args.categoria ? await matchCategories(db, companyId, args.categoria) : null;

    const label = [
      `Lançamentos de ${periodLabel(args.de, args.ate)} (data efetiva)`,
      status === 'COMPLETED' ? 'realizados' : status === 'PENDING' ? 'previstos' : 'realizados e previstos',
      match ? `categoria ${quoted(match.names)}` : '',
      supplierId ? 'do fornecedor indicado' : '',
      scope?.label ?? '',
    ].filter(Boolean).join(' · ');
    const source = { module: 'Relatórios financeiros', label, href: '/dashboard/relatorios' };
    if (args.categoria && !match) return nothingFound(source, await unknownCategory(db, companyId));
    if (scope && 'missing' in scope) return nothingFound(source, scope.missing);

    const size = await db.transaction.count({
      where: {
        company_id: companyId, deleted_at: null, effective_date: { gte: parseLocalDate(args.de), lte: parseLocalDate(args.ate) },
        ...(supplierId ? { supplier_id: supplierId } : {}),
        ...allOf(match?.where, scope?.where),
      },
    });
    if (size > MAX_SCAN_ROWS) throw new ToolLimitError();

    const reports = new PrismaFinancialReportsRepository(db, companyId);
    const grouped = (type: Type, only: typeof status) => reports.getGrouped(
      {
        startDate: args.de,
        endDate: args.ate,
        regime: 'caixa',
        status: only,
        type,
        filters: supplierId ? { supplier_id: [supplierId] } : {},
        scope: allOf(match?.where, scope?.where),
      },
      GROUP_FIELD[groupBy],
    );
    const results = await Promise.all(types.map((type) => grouped(type, status)));
    // Sem situação escolhida, separa o que já saiu ou entrou do que só está previsto:
    // "quanto gastei" não pode depender de o modelo ter filtrado.
    const settled = status ? null : await Promise.all(types.map(async (type) => (await grouped(type, 'COMPLETED'))
      .groups.reduce((sum, group) => sum + toCents(group.total), 0)));

    const propertyOf = groupBy === 'imovel' ? await propertyByCenter(context) : null;

    // Valores em centavos para a soma ser exata.
    const groups = new Map<string, { key: string; label: string; INCOME: number; EXPENSE: number }>();
    let count = 0;
    results.forEach((result, index) => {
      for (const group of result.groups) {
        const month = group.key.slice(0, 7);
        const property = propertyOf?.get(group.key);
        const key = groupBy === 'mes' ? month : property ? `imv:${property.id}` : group.key;
        const name = groupBy === 'mes' ? `${month.slice(5)}/${month.slice(0, 4)}` : property?.title ?? group.label;
        const row = groups.get(key) ?? { key, label: name, INCOME: 0, EXPENSE: 0 };
        row[types[index]] += toCents(group.total);
        count += group.count;
        groups.set(key, row);
      }
    });
    if (!count) return nothingFound(source);

    const sorted = [...groups.values()].sort((a, b) => (groupBy === 'mes'
      ? a.key.localeCompare(b.key)
      : (b.INCOME + b.EXPENSE) - (a.INCOME + a.EXPENSE) || a.label.localeCompare(b.label, 'pt-BR')));
    const total = (type: Type) => sorted.reduce((sum, row) => sum + row[type], 0);
    const both = types.length === 2;

    const values = (row: { INCOME: number; EXPENSE: number }) => ({
      ...(types.includes('INCOME') ? { receitas_formatado: formatBRL(row.INCOME / 100) } : {}),
      ...(types.includes('EXPENSE') ? { despesas_formatado: formatBRL(row.EXPENSE / 100) } : {}),
    });
    const totals = { INCOME: total('INCOME'), EXPENSE: total('EXPENSE') };
    // Média mensal = total ÷ meses do período (não dos meses que tiveram lançamento).
    const months = monthsInPeriod(args.de, args.ate);
    const average = { INCOME: Math.round(totals.INCOME / months), EXPENSE: Math.round(totals.EXPENSE / months) };
    const averageResult = Math.round((totals.INCOME - totals.EXPENSE) / months);
    const first = sorted.slice(0, MAX_GROUPS);
    const others = sorted.slice(MAX_GROUPS);

    const cells = (name: string, row: { INCOME: number; EXPENSE: number }) => ({
      grupo: name,
      receitas: row.INCOME / 100,
      despesas: row.EXPENSE / 100,
      resultado: (row.INCOME - row.EXPENSE) / 100,
    });

    return found({
      source,
      total: count,
      truncated: others.length > 0,
      rowCount: Math.min(sorted.length, MAX_GROUPS),
      data: {
        periodo: periodLabel(args.de, args.ate),
        ...values(totals),
        ...(both ? { resultado_formatado: formatBRL((totals.INCOME - totals.EXPENSE) / 100) } : {}),
        ...splitByStatus(types, totals, settled),
        // Em períodos longos ("desde sempre") a média por mês não diz nada.
        ...(months > 24 ? {} : {
          meses_considerados_na_media: months,
          ...(types.includes('INCOME') ? { media_mensal_receitas_formatado: formatBRL(average.INCOME / 100) } : {}),
          ...(types.includes('EXPENSE') ? { media_mensal_despesas_formatado: formatBRL(average.EXPENSE / 100) } : {}),
          ...(both ? { media_mensal_resultado_formatado: formatBRL(averageResult / 100) } : {}),
        }),
        ...(match ? { categorias_consideradas: match.names } : {}),
        ...scope?.data,
        agrupado_por: groupBy,
        grupos: [
          ...first.map((row) => ({
            // Centros e fornecedores costumam levar nome de pessoa ou do imóvel: vão como referência.
            grupo: row.key === 'none' ? row.label
              : row.key.startsWith('imv:') ? refs.tag('property', row.key.slice(4), row.label)
                : groupBy === 'centro' || groupBy === 'imovel' ? refs.tag('center', row.key, row.label)
                  : groupBy === 'fornecedor' ? refs.tag('supplier', row.key, row.label) : row.label,
            ...values(row),
          })),
          ...(others.length ? [{
            grupo: 'Outros',
            ...values({
              INCOME: others.reduce((sum, row) => sum + row.INCOME, 0),
              EXPENSE: others.reduce((sum, row) => sum + row.EXPENSE, 0),
            }),
          }] : []),
        ],
      },
      block: {
        kind: 'table',
        title: 'Resumo financeiro',
        total: sorted.length,
        truncated: sorted.length > 50,
        columns: [
          { key: 'grupo', label: GROUP_LABEL[groupBy], format: 'text' },
          ...(types.includes('INCOME') ? [{ key: 'receitas', label: 'Receitas', format: 'currency' as const }] : []),
          ...(types.includes('EXPENSE') ? [{ key: 'despesas', label: 'Despesas', format: 'currency' as const }] : []),
          ...(both ? [{ key: 'resultado', label: 'Resultado', format: 'currency' as const }] : []),
        ],
        rows: [
          ...sorted.slice(0, 50).map((row) => ({ id: row.key, cells: cells(row.label, row) })),
          { id: 'total', cells: cells('Total', totals) },
          {
            id: 'media',
            cells: {
              grupo: `Média mensal (${months} ${months === 1 ? 'mês' : 'meses'})`,
              receitas: average.INCOME / 100,
              despesas: average.EXPENSE / 100,
              resultado: averageResult / 100,
            },
          },
        ],
      },
    });
  },
});

export const transactionListTool = defineTool({
  name: 'listar_lancamentos',
  description: 'Lista lançamentos financeiros de um período, um a um, com valor, data, categoria e situação. Use quando pedirem os lançamentos em si, contas a pagar ou a receber, ou o que está vencido.',
  parameters: parameters({
    de: { type: 'string', description: 'AAAA-MM-DD' },
    ate: { type: 'string', description: 'AAAA-MM-DD' },
    tipo: nullable(enumOf('RECEITA', 'DESPESA', 'AMBOS'), 'null = AMBOS'),
    situacao: nullable(enumOf('PENDENTE', 'PAGO', 'TODOS'), 'null = TODOS'),
    somente_vencidos: nullable(BOOLEAN, 'true = só pendentes com data efetiva anterior a hoje'),
    texto: nullable(STRING, 'Busca na descrição (mínimo 3 letras)'),
    categoria: nullable(STRING, 'Nome da categoria ou subcategoria'),
    fornecedor_ref: nullable(STRING, 'Só os lançamentos deste fornecedor (referência como FOR-1)'),
    ...SCOPE_PARAMETERS,
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20)'),
  }),
  schema: z.object({
    de: dateArg,
    ate: dateArg,
    tipo: z.enum(['RECEITA', 'DESPESA', 'AMBOS']).nullish(),
    situacao: z.enum(['PENDENTE', 'PAGO', 'TODOS']).nullish(),
    somente_vencidos: z.boolean().nullish(),
    texto: z.string().trim().min(3).max(60).nullish(),
    categoria: z.string().trim().min(2).max(60).nullish(),
    fornecedor_ref: refArg,
    ...scopeSchema,
    limite: limitArg,
  }).strict(),
  resources: ['financial-transactions'],
  progress: 'Consultando lançamentos',
  async execute(args, context) {
    const { db, companyId, today, refs } = context;
    assertPeriod(args.de, args.ate, MAX_MONTHS);
    const scope = await resolveScope(args, context);
    const supplierId = idFromRef(refs, args.fornecedor_ref, 'supplier');
    const types = typesOf(args.tipo);
    const match = args.categoria ? await matchCategories(db, companyId, args.categoria) : null;
    const overdueOnly = args.somente_vencidos === true;
    const status = overdueOnly || args.situacao === 'PENDENTE' ? 'PENDING' : args.situacao === 'PAGO' ? 'COMPLETED' : undefined;

    const label = [
      `Lançamentos de ${periodLabel(args.de, args.ate)} (data efetiva)`,
      overdueOnly ? 'vencidos' : status === 'PENDING' ? 'pendentes' : status === 'COMPLETED' ? 'pagos' : '',
      types.length === 1 ? `${TYPE_LABEL[types[0]].toLowerCase()}s` : '',
      match ? `categoria ${quoted(match.names)}` : '',
      supplierId ? 'do fornecedor indicado' : '',
      args.texto ? `com "${args.texto}" na descrição` : '',
      scope?.label ?? '',
    ].filter(Boolean).join(' · ');
    const source = { module: 'Lançamentos', label, href: '/dashboard/lancamentos' };
    if (args.categoria && !match) return nothingFound(source, await unknownCategory(db, companyId));
    if (scope && 'missing' in scope) return nothingFound(source, scope.missing);

    const where: Prisma.TransactionWhereInput = {
      company_id: companyId,
      deleted_at: null,
      NOT: { is_transfer: true },
      effective_date: {
        gte: parseLocalDate(args.de),
        lte: parseLocalDate(args.ate),
        ...(overdueOnly ? { lt: today } : {}),
      },
      ...(status ? { status } : {}),
      ...(overdueOnly ? { canceled_at: null } : {}),
      ...(types.length === 1 ? { category: { type: types[0] } } : {}),
      ...(supplierId ? { supplier_id: supplierId } : {}),
      ...(args.texto ? { description: { contains: args.texto, mode: 'insensitive' } } : {}),
      ...allOf(match?.where, scope?.where),
    };

    const [total, sums, rows, settled] = await Promise.all([
      db.transaction.count({ where }),
      Promise.all(types.map((type) => db.transaction.aggregate({
        where: { ...where, category: { type } },
        _sum: { amount: true },
      }))),
      db.transaction.findMany({
        where,
        orderBy: [{ effective_date: overdueOnly ? 'asc' : 'desc' }, { id: 'asc' }],
        take: args.limite,
        select: {
          id: true, effective_date: true, amount: true, status: true, description: true,
          category: { select: { name: true, type: true } },
        },
      }),
      status ? null : Promise.all(types.map(async (type) => toCents(Number((await db.transaction.aggregate({
        where: { ...where, category: { type }, status: 'COMPLETED' },
        _sum: { amount: true },
      }))._sum.amount ?? 0)))),
    ]);
    if (!total) return nothingFound(source);
    const listed = Object.fromEntries(types.map((type, index) => [type, toCents(Number(sums[index]._sum.amount ?? 0))])) as Record<Type, number>;

    const situation = (row: (typeof rows)[number]) => (row.status === 'COMPLETED' ? 'Pago'
      : row.effective_date < today ? 'Vencido' : 'Pendente');

    return found({
      source,
      total,
      truncated: total > rows.length,
      rowCount: rows.length,
      data: {
        periodo: periodLabel(args.de, args.ate),
        ...scope?.data,
        ...Object.fromEntries(types.map((type, index) => [
          `soma_${type === 'INCOME' ? 'receitas' : 'despesas'}_formatado`,
          formatBRL(Number(sums[index]._sum.amount ?? 0)),
        ])),
        ...splitByStatus(types, listed, settled),
        itens: rows.map((row) => ({
          data: formatDateBR(row.effective_date),
          valor_formatado: formatBRL(Number(row.amount)),
          tipo: row.category ? TYPE_LABEL[row.category.type] : 'Sem categoria',
          categoria: row.category?.name ?? null,
          situacao: situation(row),
        })),
      },
      block: {
        kind: 'table',
        title: 'Lançamentos',
        total,
        truncated: total > rows.length,
        columns: [
          { key: 'data', label: 'Data', format: 'date' },
          { key: 'descricao', label: 'Descrição', format: 'text' },
          { key: 'categoria', label: 'Categoria', format: 'text' },
          { key: 'valor', label: 'Valor', format: 'currency' },
          { key: 'situacao', label: 'Situação', format: 'text' },
        ],
        rows: rows.map((row) => ({
          id: row.id,
          cells: {
            data: isoDate(row.effective_date),
            descricao: row.description,
            categoria: row.category?.name ?? null,
            valor: Number(row.amount),
            situacao: situation(row),
          },
        })),
      },
    });
  },
});
