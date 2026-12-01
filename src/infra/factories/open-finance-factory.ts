import 'server-only';
import { OpenFinanceUseCases } from '@/core/use-cases/open-finance/connection';
import { PluggyOpenFinanceProvider } from '@/infra/open-finance/pluggy';
import { PrismaOpenFinanceRepository } from '@/infra/repositories/prisma-open-finance-repository';

export const openFinanceUseCases = new OpenFinanceUseCases(new PrismaOpenFinanceRepository(), new PluggyOpenFinanceProvider());
