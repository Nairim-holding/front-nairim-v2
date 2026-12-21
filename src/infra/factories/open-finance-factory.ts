import 'server-only';
import { OpenFinanceUseCases } from '@/core/use-cases/open-finance/connection';
import { ReconcileStatement } from '@/core/use-cases/open-finance/reconciliation';
import { CreateTransactionUseCase } from '@/core/use-cases/financial-transaction/crud';
import { PrismaFinancialTransactionsRepository } from '@/infra/repositories/prisma-financial-transactions-repository';
import { PrismaOpenFinanceReconciliationRepository } from '@/infra/repositories/prisma-open-finance-reconciliation-repository';
import { PluggyOpenFinanceProvider } from '@/infra/open-finance/pluggy';
import { PrismaOpenFinanceRepository } from '@/infra/repositories/prisma-open-finance-repository';

export const openFinanceUseCases = new OpenFinanceUseCases(new PrismaOpenFinanceRepository(), new PluggyOpenFinanceProvider());
export const reconciliation = new ReconcileStatement(
  openFinanceUseCases, new PrismaOpenFinanceReconciliationRepository(),
  new CreateTransactionUseCase(new PrismaFinancialTransactionsRepository()),
);
