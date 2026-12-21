/**
 * `saldo_contas`: saldo de hoje de cada conta (instituição financeira ativa),
 * com a regra do gráfico "Saldo por Conta" do Dashboard: receitas − despesas
 * CONCLUÍDAS com data efetiva até hoje. Não é o saldo informado pelo banco.
 *
 * O nome da conta é cadastro livre ("Conta do João"): vai ao modelo como
 * referência `CTA` e só a tela mostra o nome.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { rankingChart } from '@/core/ai/charts';
import { formatBRL, formatDateBR } from '@/core/ai/format';
import { defineTool, found, nothingFound, parameters } from './shared';

export const accountBalanceTool = defineTool({
  name: 'saldo_contas',
  description: 'Saldo de hoje de cada conta (instituição financeira cadastrada) e o total: receitas menos despesas CONCLUÍDAS com data efetiva até hoje, a mesma regra do gráfico Saldo por Conta do Dashboard. Use para "qual o saldo das contas", "quanto tenho em cada banco". Não é o extrato do banco: lançamento não registrado não entra.',
  parameters: parameters({}),
  schema: z.object({}).strict(),
  resources: ['financial-institutions'],
  progress: 'Consultando o saldo das contas',
  async execute(_args, { db, companyId, today, refs }) {
    const source = { module: 'Dashboard', label: `Saldo por conta em ${formatDateBR(today)} (lançamentos concluídos)`, href: '/dashboard' };
    const institutions = await db.financialInstitution.findMany({
      where: { company_id: companyId, deleted_at: null, is_active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    if (!institutions.length) return nothingFound(source);

    const sums = (type: 'INCOME' | 'EXPENSE') => db.transaction.groupBy({
      by: ['financial_institution_id'],
      where: { company_id: companyId, deleted_at: null, status: 'COMPLETED', effective_date: { lte: today }, category: { type } },
      _sum: { amount: true },
    });
    const [income, expense] = await Promise.all([sums('INCOME'), sums('EXPENSE')]);
    const cents = (rows: Awaited<ReturnType<typeof sums>>) =>
      new Map(rows.map((row) => [row.financial_institution_id, Math.round(Number(row._sum.amount ?? 0) * 100)]));
    const [credits, debits] = [cents(income), cents(expense)];
    const accounts = institutions
      .map((institution) => ({ ...institution, balance: (credits.get(institution.id) ?? 0) - (debits.get(institution.id) ?? 0) }))
      .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, 'pt-BR'));
    const total = accounts.reduce((sum, account) => sum + account.balance, 0);

    return found({
      source,
      total: accounts.length,
      rowCount: accounts.length,
      data: {
        data: formatDateBR(today),
        saldo_total_formatado: formatBRL(total / 100),
        contas: accounts.map((account) => ({
          conta: refs.tag('institution', account.id, account.name),
          saldo_formatado: formatBRL(account.balance / 100),
          ...(account.balance < 0 ? { negativo: true } : {}),
        })),
      },
      block: {
        kind: 'table',
        title: 'Saldo por conta',
        total: accounts.length,
        truncated: false,
        columns: [
          { key: 'conta', label: 'Conta', format: 'text' },
          { key: 'saldo', label: 'Saldo', format: 'currency' },
        ],
        rows: [
          ...accounts.map((account) => ({ id: account.id, cells: { conta: account.name, saldo: account.balance / 100 } })),
          { id: 'total', cells: { conta: 'Total', saldo: total / 100 } },
        ],
      },
      charts: [rankingChart({
        title: 'Saldo por conta',
        subtitle: `Hoje, ${formatDateBR(today)}`,
        valueName: 'Saldo',
        tone: 'income',
        items: accounts.map((account) => ({ label: account.name, value: account.balance / 100 })),
        max: 12,
      })],
    });
  },
});
