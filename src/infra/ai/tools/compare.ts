/**
 * `comparar_periodos`: receitas, despesas e resultado de dois períodos lado a
 * lado, com diferença e variação percentual calculadas aqui (o modelo não faz
 * a conta). Mesmas regras de `resumo_financeiro`: regime de caixa (data
 * efetiva), sem transferências.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { barChart, MAX_BARS } from '@/core/ai/charts';
import { formatBRL, formatDateBR, formatPercentBR } from '@/core/ai/format';
import { PrismaFinancialReportsRepository } from '@/infra/repositories/prisma-financial-reports-repository';
import { parseLocalDate } from '@/shared/utils/date-utils';
import {
  assertPeriod, dateArg, defineTool, enumOf, found, matchCategories, MAX_SCAN_ROWS, nothingFound,
  nullable, parameters, STRING, ToolLimitError, unknownCategory,
} from './shared';
import { allOf, resolveScope, SCOPE_PARAMETERS, scopeSchema } from './transaction-scope';

const MAX_GROUPS = 15;
const TYPE_LABEL = { INCOME: 'Receitas', EXPENSE: 'Despesas' } as const;
type Type = keyof typeof TYPE_LABEL;

const toCents = (value: number) => Math.round(value * 100);
const periodLabel = (from: string, to: string) => `${formatDateBR(from)} a ${formatDateBR(to)}`;

/** Variação de A para B em %, ou null quando A é zero (não existe base de comparação). */
export function variation(from: number, to: number): number | null {
  if (from === 0) return null;
  return Math.round(((to - from) / Math.abs(from)) * 1000) / 10;
}

const direction = (difference: number) => (difference > 0 ? 'aumento' : difference < 0 ? 'queda' : 'sem variação');

function describe(from: number, to: number) {
  const difference = to - from;
  const percent = variation(from, to);
  return {
    difference,
    percent,
    text: {
      diferenca_formatado: formatBRL(difference / 100),
      sentido: direction(difference),
      variacao_formatado: percent === null ? 'sem base de comparação (o período anterior é zero)' : formatPercentBR(percent),
    },
  };
}

export const comparePeriodsTool = defineTool({
  name: 'comparar_periodos',
  description: 'Compara receitas, despesas e resultado de DOIS períodos (ex.: este mês contra o mês passado, este ano contra o ano passado, outubro contra novembro), com a diferença e a variação em % já calculadas. Use para "compare", "cresceu ou caiu", "em relação ao mês passado", "gastei mais este ano ou no ano passado" (também de um imóvel, centro, proprietário ou inquilino). O período A é a base (o anterior) e o B é o comparado (o mais recente). Cada período tem no máximo 24 meses.',
  parameters: parameters({
    a_de: { type: 'string', description: 'Período A (base): início, AAAA-MM-DD' },
    a_ate: { type: 'string', description: 'Período A (base): fim, AAAA-MM-DD' },
    b_de: { type: 'string', description: 'Período B (comparado): início, AAAA-MM-DD' },
    b_ate: { type: 'string', description: 'Período B (comparado): fim, AAAA-MM-DD' },
    tipo: nullable(enumOf('RECEITA', 'DESPESA', 'AMBOS'), 'null = AMBOS'),
    situacao: nullable(enumOf('REALIZADO', 'PREVISTO', 'TODOS'), 'null = TODOS'),
    detalhar_por_categoria: nullable({ type: 'boolean' }, 'true = mostra também o que mais mudou em cada categoria'),
    categoria: nullable(STRING, 'Só esta categoria ou subcategoria, ex.: aluguel'),
    ...SCOPE_PARAMETERS,
  }),
  schema: z.object({
    a_de: dateArg,
    a_ate: dateArg,
    b_de: dateArg,
    b_ate: dateArg,
    tipo: z.enum(['RECEITA', 'DESPESA', 'AMBOS']).nullish(),
    situacao: z.enum(['REALIZADO', 'PREVISTO', 'TODOS']).nullish(),
    detalhar_por_categoria: z.boolean().nullish(),
    categoria: z.string().trim().min(2).max(60).nullish(),
    ...scopeSchema,
  }).strict(),
  resources: ['financial-reports'],
  progress: 'Comparando os períodos',
  async execute(args, context) {
    const { db, companyId } = context;
    assertPeriod(args.a_de, args.a_ate);
    assertPeriod(args.b_de, args.b_ate);
    const types: Type[] = args.tipo === 'RECEITA' ? ['INCOME'] : args.tipo === 'DESPESA' ? ['EXPENSE'] : ['INCOME', 'EXPENSE'];
    const status = args.situacao === 'REALIZADO' ? 'COMPLETED' : args.situacao === 'PREVISTO' ? 'PENDING' : undefined;
    const match = args.categoria ? await matchCategories(db, companyId, args.categoria) : null;
    const scope = await resolveScope(args, context);
    const periodA = periodLabel(args.a_de, args.a_ate);
    const periodB = periodLabel(args.b_de, args.b_ate);
    const source = {
      module: 'Relatórios financeiros',
      label: `Comparação entre ${periodA} e ${periodB} (data efetiva, ${status === 'COMPLETED' ? 'realizados' : status === 'PENDING' ? 'previstos' : 'realizados e previstos'})${scope ? ` · ${scope.label}` : ''}`,
      href: '/dashboard/relatorios',
    };
    if (args.categoria && !match) return nothingFound(source, await unknownCategory(db, companyId));
    if (scope && 'missing' in scope) return nothingFound(source, scope.missing);

    for (const [from, to] of [[args.a_de, args.a_ate], [args.b_de, args.b_ate]]) {
      const size = await db.transaction.count({
        where: { company_id: companyId, deleted_at: null, effective_date: { gte: parseLocalDate(from), lte: parseLocalDate(to) } },
      });
      if (size > MAX_SCAN_ROWS) throw new ToolLimitError();
    }

    const reports = new PrismaFinancialReportsRepository(db, companyId);
    const load = (from: string, to: string) => Promise.all(types.map((type) => reports.getGrouped(
      { startDate: from, endDate: to, regime: 'caixa', status, type, scope: allOf(match?.where, scope?.where) },
      'category',
    )));
    const [resultsA, resultsB] = await Promise.all([load(args.a_de, args.a_ate), load(args.b_de, args.b_ate)]);

    const totalOf = (results: typeof resultsA, type: Type) => {
      const result = results[types.indexOf(type)];
      return result.groups.reduce((sum, group) => sum + toCents(group.total), 0);
    };
    const count = [...resultsA, ...resultsB].reduce((sum, result) => sum + result.groups.reduce((s, group) => s + group.count, 0), 0);
    if (!count) return nothingFound(source);

    const sums = (results: typeof resultsA) => ({ INCOME: types.includes('INCOME') ? totalOf(results, 'INCOME') : 0, EXPENSE: types.includes('EXPENSE') ? totalOf(results, 'EXPENSE') : 0 });
    const a = sums(resultsA);
    const b = sums(resultsB);

    const lines: { name: string; from: number; to: number }[] = types.map((type) => ({ name: TYPE_LABEL[type], from: a[type], to: b[type] }));
    if (types.length === 2) lines.push({ name: 'Resultado', from: a.INCOME - a.EXPENSE, to: b.INCOME - b.EXPENSE });

    // O que mais mudou por categoria (por tipo), do maior movimento para o menor.
    let categoryLines: { name: string; type: Type; from: number; to: number }[] = [];
    if (args.detalhar_por_categoria) {
      const merged = new Map<string, { name: string; type: Type; from: number; to: number }>();
      types.forEach((type, index) => {
        for (const group of resultsA[index].groups) {
          const key = `${type}:${group.key}`;
          merged.set(key, { name: group.label, type, from: toCents(group.total), to: 0 });
        }
        for (const group of resultsB[index].groups) {
          const key = `${type}:${group.key}`;
          const row = merged.get(key) ?? { name: group.label, type, from: 0, to: 0 };
          row.to = toCents(group.total);
          merged.set(key, row);
        }
      });
      categoryLines = [...merged.values()]
        .sort((x, y) => Math.abs(y.to - y.from) - Math.abs(x.to - x.from) || x.name.localeCompare(y.name, 'pt-BR'));
    }
    const shownCategories = categoryLines.slice(0, MAX_GROUPS);

    const row = (name: string, from: number, to: number) => {
      const { difference, percent } = describe(from, to);
      return { name, from: from / 100, to: to / 100, difference: difference / 100, percent };
    };

    return found({
      source,
      total: lines.length + categoryLines.length,
      truncated: categoryLines.length > shownCategories.length,
      rowCount: lines.length + shownCategories.length,
      data: {
        periodo_a_base: periodA,
        periodo_b_comparado: periodB,
        ...(match ? { categorias_consideradas: match.names } : {}),
        ...scope?.data,
        comparacao: lines.map((line) => ({
          item: line.name,
          periodo_a_formatado: formatBRL(line.from / 100),
          periodo_b_formatado: formatBRL(line.to / 100),
          ...describe(line.from, line.to).text,
        })),
        ...(args.detalhar_por_categoria ? {
          categorias_que_mais_mudaram: shownCategories.map((line) => ({
            categoria: line.name,
            tipo: TYPE_LABEL[line.type],
            periodo_a_formatado: formatBRL(line.from / 100),
            periodo_b_formatado: formatBRL(line.to / 100),
            ...describe(line.from, line.to).text,
          })),
        } : {}),
      },
      block: {
        kind: 'table',
        title: 'Comparação de períodos',
        total: lines.length + categoryLines.length,
        truncated: categoryLines.length > shownCategories.length,
        columns: [
          { key: 'item', label: 'Item', format: 'text' },
          { key: 'a', label: periodA, format: 'currency' },
          { key: 'b', label: periodB, format: 'currency' },
          { key: 'diferenca', label: 'Diferença', format: 'currency' },
          { key: 'variacao', label: 'Variação', format: 'percent' },
        ],
        rows: [
          ...lines.map((line) => {
            const { name, from, to, difference, percent } = row(line.name, line.from, line.to);
            return { id: name, cells: { item: name, a: from, b: to, diferenca: difference, variacao: percent } };
          }),
          ...shownCategories.map((line, index) => {
            const { from, to, difference, percent } = row(line.name, line.from, line.to);
            return {
              id: `categoria-${index}`,
              cells: { item: `${line.name} (${TYPE_LABEL[line.type].toLowerCase()})`, a: from, b: to, diferenca: difference, variacao: percent },
            };
          }),
        ],
      },
      // Com detalhe, as categorias que mais mudaram; senão, receitas, despesas e resultado.
      charts: [(() => {
        const chartLines = shownCategories.length >= 2
          ? shownCategories.slice(0, MAX_BARS).map((line) => ({ ...line, name: types.length === 2 ? `${line.name} (${TYPE_LABEL[line.type].toLowerCase()})` : line.name }))
          : lines;
        return barChart({
          title: shownCategories.length >= 2 ? 'Categorias que mais mudaram' : 'Comparação de períodos',
          orientation: shownCategories.length >= 2 ? 'horizontal' : 'vertical',
          categories: chartLines.map((line) => line.name),
          series: [
            { name: periodA, tone: 'muted', values: chartLines.map((line) => line.from / 100) },
            { name: periodB, tone: 'neutral', values: chartLines.map((line) => line.to / 100) },
          ],
        });
      })()],
    });
  },
});
