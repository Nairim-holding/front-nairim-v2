import { financialDateField } from '@/core/entities/financial-report';
import prisma from '@/infra/database/prisma';
import type { FinancialReportsRepository } from '@/core/repositories/financial-reports-repository';
import type {
  DemonstrativoResult,
  DfcGroupBy,
  DfcLine,
  ExtratoResult,
  GroupedReportResult,
  IncomeExpenseResult,
  ReportGroup,
  ReportGroupBy,
  ReportItem,
  ReportParams,
} from '@/core/entities/financial-report';
import { parseLocalDate, formatLocalDate, displayDate } from '@/shared/utils/date-utils';
import { isConsolidatedReporting } from '@/infra/database/reporting-context';
import { reportingIdentity } from '@/shared/utils/reporting-identity';

/**
 * Implementação Prisma de {@link FinancialReportsRepository}.
 * Porte de api-nairim-v2/src/services/ReportService.ts.
 * Tenant-scoped: `Transaction` está em TENANT_MODELS.
 *
 * Camada: infra.
 */

// Campos de FK que aceitam multi-seleção (IN) nos relatórios.
const MULTI_SELECT_FIELDS = [
  'financial_institution_id',
  'card_id',
  'category_id',
  'subcategory_id',
  'center_id',
  'supplier_id',
];

const INCLUDE_CONFIG = {
  category: { select: { id: true, name: true, type: true } },
  subcategory: { select: { id: true, name: true } },
  financial_institution: { select: { id: true, name: true } },
  card: { select: { id: true, name: true } },
  center: { select: { id: true, name: true } },
  supplier: { select: { id: true, legal_name: true, trade_name: true } },
} as const;

// Tipo mínimo comum às duas variantes de `include` usadas (padrão e a do
// Demonstrativo, que estende `category` com `dfc_group`) — evita `any` sem
// duplicar a interface completa gerada pelo Prisma.
interface RawTransaction {
  id: string;
  description: string;
  amount: unknown;
  event_date: Date;
  effective_date: Date;
  status: string;
  category: { id: string; name: string; type: string; dfc_group?: string | null } | null;
  subcategory: { id: string; name: string } | null;
  financial_institution: { id: string; name: string } | null;
  card: { id: string; name: string } | null;
  supplier: { id: string; legal_name: string; trade_name: string | null } | null;
  center: { id: string; name: string } | null;
}

type DfcGroupKey = 'TAXES' | 'VARIABLE_EXPENSE' | 'FIXED_EXPENSE' | 'PAYROLL';

/** Sem acentos, minúsculo, espaços colapsados — para comparar nome de categoria. */
function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fallback de classificação do DFC pelo NOME da categoria, usado só quando
 * `Category.dfc_group` está nulo.
 *
 * Motivo: a coluna `dfc_group` nasceu vazia (migration
 * 20260804120000_add_category_dfc_group não fez backfill). Quem já tinha o
 * plano de contas montado com os próprios nomes do DFC — "Impostos",
 * "Despesas Fixas", "Despesas Variáveis", "Pessoas" — via TODAS as despesas
 * caírem em "Outras Despesas (sem classificação DFC)" e as linhas de Impostos/
 * Fixas/Variáveis/Pessoal zeradas, com um aviso pedindo para classificar
 * categorias que, pelo nome, já estavam classificadas.
 *
 * `dfc_group` continua sendo a fonte de verdade: quando preenchido, manda.
 * Ordem importa — "variável" antes de "fixa" só por clareza, e os marcadores
 * são específicos o bastante para não se cruzarem.
 */
const DFC_NAME_FALLBACK: [DfcGroupKey, RegExp][] = [
  ['VARIABLE_EXPENSE', /variave(l|is)/],
  ['FIXED_EXPENSE', /\bfix[oa]s?\b/],
  // "das" (guia do Simples) ficou de fora de propósito: é preposição comum em
  // nome de categoria ("Despesas das Lojas") e classificaria errado.
  ['TAXES', /\bimposto|\btributo|\bdarf\b|simples nacional|\birpj\b|\bcsll\b|\biss\b|\bicms\b|\bpis\b|\bcofins\b/],
  ['PAYROLL', /\bpessoal\b|\bpessoas?\b|folha de pagamento|\bfolha\b|salario|pro.?labore|decimo terceiro|\b13o?\b|rescisao|\bferias\b|encargo/],
];

/** Grupo do DFC da categoria: o campo salvo ou, na falta dele, o inferido pelo nome. */
function dfcGroupOf(category: RawTransaction['category']): string | null {
  if (!category) return null;
  if (category.dfc_group) return category.dfc_group;

  const name = normalizeName(category.name ?? '');
  if (!name) return null;
  for (const [group, pattern] of DFC_NAME_FALLBACK) {
    if (pattern.test(name)) return group;
  }
  return null;
}

function mapItem(t: RawTransaction): ReportItem {
  return {
    id: t.id,
    description: t.description,
    amount: Number(t.amount),
    event_date: t.event_date,
    effective_date: t.effective_date,
    status: t.status,
    category: t.category ? { id: t.category.id, name: t.category.name } : null,
    subcategory: t.subcategory ? { id: t.subcategory.id, name: t.subcategory.name } : null,
    financialInstitution: t.financial_institution ? { id: t.financial_institution.id, name: t.financial_institution.name } : null,
    card: t.card ? { id: t.card.id, name: t.card.name } : null,
    supplier: t.supplier ? { id: t.supplier.id, name: t.supplier.trade_name ?? t.supplier.legal_name } : null,
    center: t.center ? { id: t.center.id, name: t.center.name } : null,
  };
}

function groupKeyOf(t: RawTransaction, groupBy: ReportGroupBy | DfcGroupBy, dateField: 'effective_date' | 'event_date'): { key: string; label: string } {
  switch (groupBy) {
    case 'day': {
      const key = formatLocalDate(t[dateField]);
      return { key, label: displayDate(t[dateField]) };
    }
    case 'description':
      return { key: t.description, label: t.description };
    case 'category':
      return t.category ? { key: isConsolidatedReporting() ? reportingIdentity(t.category.type, t.category.name) : t.category.id, label: t.category.name } : { key: 'none', label: 'Sem categoria' };
    case 'subcategory':
      return t.subcategory ? { key: isConsolidatedReporting() ? reportingIdentity(t.category?.type, t.category?.name, t.subcategory.name) : t.subcategory.id, label: t.subcategory.name } : { key: 'none', label: 'Sem subcategoria' };
    case 'contact':
      return t.supplier ? { key: t.supplier.id, label: t.supplier.trade_name ?? t.supplier.legal_name } : { key: 'none', label: 'Sem contato' };
    case 'center':
      return t.center ? { key: t.center.id, label: t.center.name } : { key: 'none', label: 'Sem centro' };
  }
}

/** Agrupa uma lista de transações, ordenando grupos por total desc e itens por data asc. */
function buildGroups(transactions: RawTransaction[], groupBy: ReportGroupBy | DfcGroupBy, dateField: 'effective_date' | 'event_date'): ReportGroup[] {
  const byKey = new Map<string, ReportGroup>();

  for (const t of transactions) {
    const { key, label } = groupKeyOf(t, groupBy, dateField);
    let group = byKey.get(key);
    if (!group) {
      group = { key, label, total: 0, count: 0, items: [] };
      byKey.set(key, group);
    }
    group.total += Number(t.amount);
    group.count += 1;
    group.items.push(mapItem(t));
  }

  const groups = Array.from(byKey.values());
  for (const group of groups) {
    group.items.sort((a, b) => {
      const diff = parseLocalDate(a[dateField]).getTime() - parseLocalDate(b[dateField]).getTime();
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });
  }
  groups.sort((a, b) => b.total - a.total);

  return groups;
}

export class PrismaFinancialReportsRepository implements FinancialReportsRepository {
  /**
   * @param db permite usar o client somente leitura do assistente de IA.
   * @param companyId quando informado, entra explícito no `where` (além da
   *   injeção automática de tenant).
   */
  constructor(private readonly db: typeof prisma = prisma, private readonly companyId?: string) {}

  /**
   * Monta o where-base dos relatórios: soft delete, exclusão de
   * transferências, período na data do regime (caixa = effective_date,
   * competencia = event_date), status, tipo (via category.type) e os
   * filtros multi-seleção de FKs.
   */
  private buildBaseWhere(params: ReportParams): { where: Record<string, unknown>; dateField: 'effective_date' | 'event_date'; start: Date } {
    const dateField = financialDateField(params.regime);

    const start = parseLocalDate(params.startDate);
    const end = parseLocalDate(params.endDate);

    const where: Record<string, unknown> = {
      ...(this.companyId ? { company_id: this.companyId } : {}),
      deleted_at: null,
      NOT: { is_transfer: true },
      [dateField]: { gte: start, lte: end },
    };

    if (params.status) where.status = params.status;
    if (params.type) where.category = { type: params.type };
    if (params.scope) where.AND = [params.scope];

    Object.entries(params.filters ?? {}).forEach(([key, values]) => {
      if (!MULTI_SELECT_FIELDS.includes(key)) return;
      const list = (Array.isArray(values) ? values : [values]).filter((v) => typeof v === 'string' && v.trim() !== '');
      if (list.length > 0) where[key] = { in: list };
    });

    return { where, dateField, start };
  }

  /**
   * Saldo anterior: receitas - despesas de lançamentos COMPLETED com data do
   * regime anterior a startDate, respeitando os demais filtros. Com filtro
   * status=PENDING não se aplica (= 0). Compartilhado entre Extrato e
   * Receitas/Despesas (Fluxo de Caixa), que têm o mesmo Resumo.
   *
   * ⚠️ Transferências ENTRAM aqui (o `NOT: { is_transfer: true }` do where-base
   * é removido). Saldo anterior é saldo de conta, não receita/despesa: uma
   * transferência de/para a instituição filtrada move o dinheiro de verdade e
   * precisa contar. Excluindo-a, o Extrato filtrado por uma conta (ex.: BB)
   * abria com saldo menor que o real e divergia do "Saldo da(s) conta(s)" da
   * tela de Lançamentos, que sempre incluiu transferências
   * (prisma-financial-transactions-repository.ts → accumulatedBalance).
   * Sem filtro de instituição não muda nada: entrada e saída se anulam.
   */
  private async computeSaldoAnterior(
    params: ReportParams,
    where: Record<string, unknown>,
    dateField: 'effective_date' | 'event_date',
    start: Date,
  ): Promise<number> {
    if (params.status === 'PENDING') return 0;

    const { [dateField]: _period, status: _status, NOT: _excludeTransfers, ...rest } = where;
    const previousWhere: Record<string, unknown> = {
      ...rest,
      [dateField]: { lt: start },
      status: 'COMPLETED',
    };

    const sumByType = async (type: 'INCOME' | 'EXPENSE'): Promise<number> => {
      const category = (previousWhere.category as Record<string, unknown>) ?? {};
      const result = await this.db.transaction.aggregate({
        where: { ...previousWhere, category: { ...category, type } },
        _sum: { amount: true },
      });
      return Number(result._sum.amount ?? 0);
    };

    const [previousIncome, previousExpense] = await Promise.all([sumByType('INCOME'), sumByType('EXPENSE')]);
    return previousIncome - previousExpense;
  }

  async getGrouped(params: ReportParams, groupBy: ReportGroupBy): Promise<GroupedReportResult> {
    const { where, dateField } = this.buildBaseWhere(params);

    const transactions = await this.db.transaction.findMany({ where, include: INCLUDE_CONFIG });

    const groups = buildGroups(transactions as RawTransaction[], groupBy, dateField);
    const totalGeral = groups.reduce((sum, g) => sum + g.total, 0);

    return { groups, totalGeral };
  }

  /**
   * Saldo acumulado (balance): running balance que parte do saldoAnterior e
   * soma TODAS as linhas exibidas (crédito - débito), independentemente do
   * status de cada linha. Quando o filtro de status é PENDING, saldoAnterior
   * não se aplica (fica 0) e o acumulado parte do zero.
   */
  async getExtrato(params: ReportParams): Promise<ExtratoResult> {
    const { where, dateField, start } = this.buildBaseWhere(params);

    const transactions = await this.db.transaction.findMany({
      where,
      include: INCLUDE_CONFIG,
      orderBy: [{ [dateField]: 'asc' }, { statement_order: { sort: 'asc', nulls: 'first' } }, { created_at: 'asc' }, { id: 'asc' }],
    });

    const saldoAnterior = await this.computeSaldoAnterior(params, where, dateField, start);

    let balance = saldoAnterior;
    let totalReceitas = 0;
    let totalDespesas = 0;

    const items = (transactions as RawTransaction[]).map((t) => {
      const isIncome = t.category?.type === 'INCOME';
      const amount = Number(t.amount);
      const credit = isIncome ? amount : 0;
      const debit = isIncome ? 0 : amount;
      totalReceitas += credit;
      totalDespesas += debit;
      balance += credit - debit;

      return { ...mapItem(t), credit, debit, balance };
    });

    const balancoPeriodo = totalReceitas - totalDespesas;

    return {
      items,
      summary: {
        saldoAnterior,
        totalReceitas,
        totalDespesas,
        balancoPeriodo,
        saldoFinal: saldoAnterior + balancoPeriodo,
      },
    };
  }

  /** Resumo igual ao do Extrato (mesmo Saldo Anterior/Final) — decisão de negócio do backend original. */
  async getIncomeExpense(params: ReportParams): Promise<IncomeExpenseResult> {
    const effectiveParams: ReportParams = { ...params, type: undefined };
    const { where, dateField, start } = this.buildBaseWhere(effectiveParams);

    const transactions = (await this.db.transaction.findMany({ where, include: INCLUDE_CONFIG })) as RawTransaction[];

    const receitas = transactions.filter((t) => t.category?.type === 'INCOME');
    const despesas = transactions.filter((t) => t.category?.type === 'EXPENSE');

    const buildSide = (list: RawTransaction[]) => {
      const groups = buildGroups(list, 'category', dateField).map((g) => ({
        categoryId: g.key,
        category: g.label,
        total: g.total,
        count: g.count,
        items: g.items,
      }));
      const total = groups.reduce((sum, g) => sum + g.total, 0);
      return { groups, total };
    };

    const receitasResult = buildSide(receitas);
    const despesasResult = buildSide(despesas);

    const saldoAnterior = await this.computeSaldoAnterior(effectiveParams, where, dateField, start);
    const balancoPeriodo = receitasResult.total - despesasResult.total;

    return {
      receitas: receitasResult,
      despesas: despesasResult,
      summary: {
        saldoAnterior,
        totalReceitas: receitasResult.total,
        totalDespesas: despesasResult.total,
        balancoPeriodo,
        saldoFinal: saldoAnterior + balancoPeriodo,
      },
    };
  }

  /**
   * Ignora o filtro de type (precisa das duas pontas). A linha do DFC de cada
   * despesa vem de {@link dfcGroupOf}: `Category.dfc_group` quando preenchido,
   * senão o grupo inferido pelo nome da categoria. O que não cai em nenhum
   * grupo volta em `unclassifiedExpenseTotal` para o front avisar o usuário
   * (evita "sumir" dinheiro do relatório em silêncio).
   */
  async getDemonstrativo(params: ReportParams, groupBy: DfcGroupBy = 'day'): Promise<DemonstrativoResult> {
    const { where, dateField } = this.buildBaseWhere({ ...params, type: undefined });

    const transactions = (await this.db.transaction.findMany({
      where,
      // Seleciona apenas os campos usados pelo DFC. Algumas bases ainda não
      // receberam Transaction.statement_order; o select implícito do Prisma
      // tentava ler essa coluna e impedia a exibição de todo o demonstrativo.
      select: {
        id: true,
        description: true,
        amount: true,
        event_date: true,
        effective_date: true,
        status: true,
        ...INCLUDE_CONFIG,
        category: { select: { id: true, name: true, type: true, dfc_group: true } },
      },
    })) as RawTransaction[];

    const incomeTxns = transactions.filter((t) => t.category?.type === 'INCOME');
    const expenseTxns = transactions.filter((t) => t.category?.type === 'EXPENSE');
    const byDfcGroup = (group: string) => expenseTxns.filter((t) => dfcGroupOf(t.category) === group);

    const impostosTxns = byDfcGroup('TAXES');
    const variaveisTxns = byDfcGroup('VARIABLE_EXPENSE');
    const fixasTxns = byDfcGroup('FIXED_EXPENSE');
    const pessoalTxns = byDfcGroup('PAYROLL');
    // Despesa que não caiu em nenhum grupo (nem por `dfc_group`, nem pelo nome
    // da categoria) não pertence a nenhuma linha do DFC. Antes ela simplesmente
    // sumia do relatório (Tarefa 5.4: "só considerou as Receitas") — agora entra
    // numa linha própria, sem ser reclassificada como Fixa, e continua
    // sinalizada para o usuário.
    const unclassifiedTxns = expenseTxns.filter((t) => !dfcGroupOf(t.category));

    const sumOf = (list: RawTransaction[]) => list.reduce((sum, t) => sum + Number(t.amount), 0);
    const groupsOf = (list: RawTransaction[]) =>
      buildGroups(list, groupBy, dateField).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));

    const receitaBruta = sumOf(incomeTxns);
    const devolucoes = 0;
    const impostos = sumOf(impostosTxns);
    const resultadoBruto = receitaBruta - devolucoes - impostos;
    const despesasVariaveis = sumOf(variaveisTxns);
    const lucroOperacionalBruto = resultadoBruto - despesasVariaveis;
    const despesasFixas = sumOf(fixasTxns);
    const despesasPessoal = sumOf(pessoalTxns);
    const despesasSemClassificacao = sumOf(unclassifiedTxns);
    const resultado = lucroOperacionalBruto - despesasFixas - despesasPessoal - despesasSemClassificacao;

    const lines: DfcLine[] = [
      { key: 'receita_bruta', label: 'Receita Bruta', kind: 'line', sign: 1, total: receitaBruta, groups: groupsOf(incomeTxns) },
      { key: 'devolucoes', label: 'Devoluções', kind: 'line', sign: -1, total: devolucoes, groups: [] },
      { key: 'impostos', label: 'Impostos', kind: 'line', sign: -1, total: impostos, groups: groupsOf(impostosTxns) },
      { key: 'resultado_bruto', label: 'Resultado Bruto', kind: 'subtotal', sign: resultadoBruto < 0 ? -1 : 1, total: resultadoBruto, groups: [] },
      { key: 'despesas_variaveis', label: 'Total de Despesas Variáveis', kind: 'line', sign: -1, total: despesasVariaveis, groups: groupsOf(variaveisTxns) },
      { key: 'lucro_operacional_bruto', label: 'Lucro Operacional Bruto', kind: 'subtotal', sign: lucroOperacionalBruto < 0 ? -1 : 1, total: lucroOperacionalBruto, groups: [] },
      { key: 'despesas_fixas', label: 'Total Despesas Fixas', kind: 'line', sign: -1, total: despesasFixas, groups: groupsOf(fixasTxns) },
      { key: 'despesas_pessoal', label: 'Despesas com Pessoal', kind: 'line', sign: -1, total: despesasPessoal, groups: groupsOf(pessoalTxns) },
    ];

    if (unclassifiedTxns.length > 0) {
      lines.push({
        key: 'despesas_sem_classificacao',
        label: 'Outras Despesas (sem classificação DFC)',
        kind: 'line',
        sign: -1,
        total: despesasSemClassificacao,
        groups: groupsOf(unclassifiedTxns),
      });
    }

    lines.push({
      key: 'resultado',
      label: 'Resultado (Lucro/Prejuízo Líquido)',
      kind: 'final',
      sign: resultado < 0 ? -1 : 1,
      total: resultado,
      groups: [],
    });

    // Agrupa por categoria para o aviso apontar exatamente o que classificar.
    const unclassifiedByCategory = new Map<string, { id: string; name: string; total: number }>();
    for (const txn of unclassifiedTxns) {
      const category = txn.category;
      if (!category) continue;
      const key = isConsolidatedReporting() ? reportingIdentity(category.type, category.name) : category.id;
      const entry = unclassifiedByCategory.get(key)
        ?? { id: category.id, name: category.name, total: 0 };
      entry.total += Number(txn.amount);
      unclassifiedByCategory.set(key, entry);
    }

    return {
      groupBy,
      lines,
      unclassifiedExpenseTotal: despesasSemClassificacao,
      // Maior peso primeiro: classificar essas resolve a maior parte do desvio.
      unclassifiedExpenseCategories: Array.from(unclassifiedByCategory.values())
        .sort((a, b) => b.total - a.total),
    };
  }
}

export const prismaFinancialReportsRepository = new PrismaFinancialReportsRepository();
