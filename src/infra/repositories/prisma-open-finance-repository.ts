import type { OpenFinanceConnection, OpenFinanceProfile } from '@/core/entities/open-finance';
import type { OpenFinanceRepository } from '@/core/repositories/open-finance-repository';
import prisma from '@/infra/database/prisma';

export class PrismaOpenFinanceRepository implements OpenFinanceRepository {
  async find(companyId: string) {
    const connection = await prisma.openFinanceConnection.findUnique({ where: { company_id: companyId } });
    return connection && { ...connection, profile: connection.profile === 'PF' ? 'PF' as const : 'PJ' as const };
  }

  async create(companyId: string, profile: OpenFinanceProfile) {
    const connection = await prisma.openFinanceConnection.create({ data: { company_id: companyId, profile } });
    return { ...connection, profile };
  }

  async attachItem(connection: OpenFinanceConnection, itemId: string) {
    const result = await prisma.openFinanceConnection.updateMany({
      where: { id: connection.id, item_id: null },
      data: { item_id: itemId },
    });
    return result.count === 1;
  }

  async selectAccount(connection: OpenFinanceConnection, accountId: string) {
    const result = await prisma.openFinanceConnection.updateMany({
      where: { id: connection.id, item_id: connection.item_id, account_id: null },
      data: { account_id: accountId },
    });
    return result.count === 1;
  }

  async remove(connection: OpenFinanceConnection) {
    const result = await prisma.openFinanceConnection.deleteMany({
      where: { id: connection.id, item_id: connection.item_id },
    });
    return result.count === 1;
  }
}
