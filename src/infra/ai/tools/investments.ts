/**
 * `resumo_investimentos`: saldo atual dos investimentos ("Meus Investimentos"),
 * quanto foi aplicado, o rendimento acumulado e o que vence em breve. Usa a
 * mesma regra de saldo da grid da tela (saldo informado no mês ou saldo anterior
 * mais aportes).
 *
 * Instituição e nome do produto são texto do cadastro: aparecem só na tela; o
 * modelo recebe o tipo do produto e os valores.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { donutChart } from '@/core/ai/charts';
import { formatBRL, formatDateBR, isoDate, sumMoney } from '@/core/ai/format';
import { monthKey, resolveInvestmentHistory } from '@/core/use-cases/investment/dashboard-math';
import {
  assertScan, BOOLEAN, defineTool, found, INTEGER, limitArg, MAX_SCAN_ROWS, nothingFound, nullable, parameters,
} from './shared';

const PRODUCT_LABEL: Record<string, string> = {
  CDB: 'CDB', RDB: 'RDB', LCI: 'LCI', LCA: 'LCA', LC: 'LC', LF: 'LF', TESOURO_DIRETO: 'Tesouro Direto', POUPANCA: 'Poupança',
  DEBENTURE: 'Debênture', CRI: 'CRI', CRA: 'CRA', COE: 'COE', FUNDO: 'Fundo', PREVIDENCIA: 'Previdência', ACAO: 'Ações',
  FII: 'FII', ETF: 'ETF', BDR: 'BDR', CRIPTO: 'Criptomoedas', OUTRO: 'Outro',
};
const productLabel = (type: string) => PRODUCT_LABEL[type] ?? type;
const MATURITY_WINDOW_DAYS = 90;

export const investmentSummaryTool = defineTool({
  name: 'resumo_investimentos',
  description: 'Investimentos financeiros (CDB, LCI, fundos, ações, tesouro etc. da tela Meus Investimentos): saldo atual total, quanto foi aplicado, rendimento acumulado, totais por tipo de produto e o que vence nos próximos 90 dias. Use para "quanto tenho investido", "qual o saldo dos meus investimentos", "quanto rendeu". Não inclui imóveis: para o valor dos imóveis use o patrimônio em imóveis.',
  parameters: parameters({
    incluir_liquidados: nullable(BOOLEAN, 'true = inclui os já liquidados; null = só os ativos'),
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20): quantos investimentos mostrar na tabela'),
  }),
  schema: z.object({
    incluir_liquidados: z.boolean().nullish(),
    limite: limitArg,
  }).strict(),
  resources: ['investments'],
  progress: 'Consultando os investimentos',
  async execute(args, { db, companyId, today }) {
    const source = {
      module: 'Investimentos',
      label: `Investimentos ${args.incluir_liquidados ? 'ativos e liquidados' : 'ativos'} em ${formatDateBR(today)}`,
      href: '/dashboard/investimentos',
    };
    const records = await db.investment.findMany({
      where: { company_id: companyId, deleted_at: null, ...(args.incluir_liquidados ? {} : { liquidated_at: null }) },
      select: {
        id: true, product_type: true, product: true, partition: true, application_date: true, maturity_date: true,
        invested_amount: true, liquidated_at: true, financial_institution: { select: { name: true } },
      },
      take: MAX_SCAN_ROWS,
    });
    assertScan(records);
    if (!records.length) return nothingFound(source);

    const ids = records.map((record) => record.id);
    const [transactions, balances] = await Promise.all([
      db.investmentTransaction.findMany({
        where: { investment_id: { in: ids } },
        select: { investment_id: true, type: true, date: true, amount: true },
        take: MAX_SCAN_ROWS,
      }),
      db.investmentMonthBalance.findMany({
        where: { investment_id: { in: ids } },
        select: { investment_id: true, year: true, month: true, balance: true },
        take: MAX_SCAN_ROWS,
      }),
    ]);
    assertScan(transactions, balances);

    const endKey = monthKey(today.getUTCFullYear(), today.getUTCMonth() + 1);
    const limit = new Date(today.getTime() + MATURITY_WINDOW_DAYS * 86_400_000);
    const positions = records.map((record) => {
      const own = transactions
        .filter((item) => item.investment_id === record.id)
        .map((item) => ({ date: isoDate(item.date), type: item.type, amount: Number(item.amount) }));
      const manual = new Map(balances.filter((item) => item.investment_id === record.id).map((item) => [monthKey(item.year, item.month), Number(item.balance)]));
      const history = resolveInvestmentHistory(isoDate(record.application_date), Number(record.invested_amount), own, manual, endKey);
      const balance = history.balances.get(endKey) ?? null;
      const applied = sumMoney([Number(record.invested_amount), ...history.applied.values()]);
      return { record, balance, applied, yieldAmount: balance === null ? null : sumMoney([balance, -applied]) };
    });

    const known = positions.filter((position) => position.balance !== null);
    const totalBalance = sumMoney(known.map((position) => position.balance ?? 0));
    const totalApplied = sumMoney(known.map((position) => position.applied));
    const totalYield = sumMoney([totalBalance, -totalApplied]);
    const types = new Map<string, { count: number; balances: number[] }>();
    for (const position of known) {
      const label = productLabel(position.record.product_type);
      const entry = types.get(label) ?? { count: 0, balances: [] };
      entry.count += 1;
      entry.balances.push(position.balance ?? 0);
      types.set(label, entry);
    }
    const maturing = positions.filter((position) => position.record.maturity_date && position.record.maturity_date >= today && position.record.maturity_date <= limit && !position.record.liquidated_at);
    const ranked = [...positions].sort((a, b) => (b.balance ?? -1) - (a.balance ?? -1) || a.record.id.localeCompare(b.record.id));
    const shown = ranked.slice(0, args.limite);

    return found({
      source,
      total: positions.length,
      truncated: positions.length > shown.length,
      rowCount: shown.length,
      data: {
        investimentos: positions.length,
        sem_saldo_apurado: positions.length - known.length,
        saldo_total_formatado: formatBRL(totalBalance),
        total_aplicado_formatado: formatBRL(totalApplied),
        rendimento_acumulado_formatado: formatBRL(totalYield),
        por_tipo_de_produto: [...types.entries()]
          .sort((x, y) => sumMoney(y[1].balances) - sumMoney(x[1].balances))
          .map(([tipo, entry]) => ({ tipo, investimentos: entry.count, saldo_formatado: formatBRL(sumMoney(entry.balances)) })),
        vencimentos_proximos: {
          prazo: `próximos ${MATURITY_WINDOW_DAYS} dias`,
          investimentos: maturing.length,
          saldo_formatado: formatBRL(sumMoney(maturing.map((position) => position.balance ?? 0))),
        },
        aviso: 'Saldo = último saldo informado no mês ou o saldo anterior mais os aportes; o rendimento é o saldo menos o que foi aplicado.',
      },
      block: {
        kind: 'table',
        title: 'Investimentos',
        total: positions.length,
        truncated: positions.length > shown.length,
        columns: [
          { key: 'produto', label: 'Produto', format: 'text' },
          { key: 'instituicao', label: 'Instituição', format: 'text' },
          { key: 'vencimento', label: 'Vencimento', format: 'date' },
          { key: 'aplicado', label: 'Aplicado', format: 'currency' },
          { key: 'saldo', label: 'Saldo', format: 'currency' },
          { key: 'rendimento', label: 'Rendimento', format: 'currency' },
        ],
        rows: shown.map((position) => ({
          id: position.record.id,
          cells: {
            produto: `${productLabel(position.record.product_type)} · ${position.record.product}`,
            instituicao: position.record.partition
              ? `${position.record.financial_institution.name} - ${position.record.partition}`
              : position.record.financial_institution.name,
            vencimento: position.record.maturity_date ? isoDate(position.record.maturity_date) : null,
            aplicado: position.applied,
            saldo: position.balance,
            rendimento: position.yieldAmount,
          },
        })),
      },
      charts: [donutChart({
        title: 'Saldo por tipo de produto',
        subtitle: `Hoje, ${formatDateBR(today)}`,
        slices: [...types.entries()]
          .map(([name, entry]) => ({ name, value: sumMoney(entry.balances), tone: 'series' as const }))
          .sort((a, b) => b.value - a.value),
        center: { value: totalBalance, label: 'saldo total', format: 'currency' },
      })],
    });
  },
});
