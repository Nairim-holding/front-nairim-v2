/**
 * Planejado (tela Planejamento e controle) para comparar com o realizado nas
 * respostas do assistente: mesma regra dos gráficos do Resumo — um valor por
 * mês do período (`sumPlannedOverMonths` com `overPeriod`), e o planejado da
 * categoria soma o dela com o das subcategorias ativas.
 *
 * Só com a permissão `planning`. Se a leitura falhar (ex.: GRANT ainda não
 * aplicado no ambiente), a resposta sai sem o planejado em vez de falhar.
 *
 * Camada: infra.
 */
import { monthsBetween, sumPlannedOverMonths } from '@/core/utils/planned-amount';
import type { ToolContext } from './shared';

export interface PlannedAmounts {
  /** Planejado da categoria, já com as subcategorias, em centavos. */
  byCategory: Map<string, number>;
  /** Planejado da subcategoria, em centavos. */
  bySubcategory: Map<string, number>;
  /** "Alimentação" ou "Alimentação › Padaria", pelo ID. */
  names: Map<string, string>;
  /** Tipo (INCOME/EXPENSE) de cada categoria e subcategoria, pelo ID. */
  types: Map<string, 'INCOME' | 'EXPENSE'>;
  /** Categoria de cada subcategoria. */
  parents: Map<string, string>;
}

const toCents = (value: number) => Math.round(value * 100);

export async function loadPlanned(context: Pick<ToolContext, 'db' | 'companyId' | 'can'>, from: string, to: string): Promise<PlannedAmounts | null> {
  if (!context.can('planning')) return null;
  const { db, companyId } = context;
  try {
    const months = monthsBetween(from, to);
    const [plannings, categories] = await Promise.all([
      db.planning.findMany({
        where: { company_id: companyId, deleted_at: null },
        select: {
          category_id: true, subcategory_id: true, type: true, default_amount: true,
          monthly_values: { select: { month: true, amount: true } },
        },
      }),
      db.category.findMany({
        where: { company_id: companyId, deleted_at: null, is_active: true },
        select: {
          id: true, name: true, type: true,
          subcategories: { where: { deleted_at: null, is_active: true }, select: { id: true, name: true } },
        },
      }),
    ]);
    const plan = new Map(plannings.map((row) => [`${row.category_id}::${row.subcategory_id ?? ''}`, row]));
    const amounts: PlannedAmounts = { byCategory: new Map(), bySubcategory: new Map(), names: new Map(), types: new Map(), parents: new Map() };
    for (const category of categories) {
      let total = toCents(sumPlannedOverMonths(plan.get(`${category.id}::`), months, true));
      amounts.names.set(category.id, category.name);
      amounts.types.set(category.id, category.type);
      for (const sub of category.subcategories) {
        const planned = toCents(sumPlannedOverMonths(plan.get(`${category.id}::${sub.id}`), months, true));
        total += planned;
        amounts.names.set(sub.id, `${category.name} › ${sub.name}`);
        amounts.types.set(sub.id, category.type);
        amounts.parents.set(sub.id, category.id);
        if (planned) amounts.bySubcategory.set(sub.id, planned);
      }
      if (total) amounts.byCategory.set(category.id, total);
    }
    return amounts;
  } catch (error) {
    console.warn('[ai] planejamento indisponível para o assistente', (error as { code?: string })?.code ?? 'sem código');
    return null;
  }
}

/**
 * Planejado do que a pessoa pediu (categorias e subcategorias encontradas pelo
 * nome). Subcategoria cuja categoria também foi encontrada não conta duas vezes.
 */
export function plannedForMatch(amounts: PlannedAmounts, match: { categoryIds: string[]; subcategoryIds: string[] }) {
  const categories = new Set(match.categoryIds);
  const subcategories = match.subcategoryIds.filter((id) => !categories.has(amounts.parents.get(id) ?? ''));
  const planned = (id: string) => amounts.byCategory.get(id) ?? amounts.bySubcategory.get(id) ?? 0;
  const ids = [...categories, ...subcategories].filter((id) => planned(id) > 0);
  return {
    cents: ids.reduce((sum, id) => sum + planned(id), 0),
    names: ids.map((id) => amounts.names.get(id) ?? ''),
    types: new Set(ids.map((id) => amounts.types.get(id))),
  };
}
