import type { OpenFinanceConnection, OpenFinanceProfile, OpenFinanceSource } from '@/core/entities/open-finance';
import type { OpenFinanceRepository } from '@/core/repositories/open-finance-repository';
import prisma from '@/infra/database/prisma';

export class PrismaOpenFinanceRepository implements OpenFinanceRepository {
  async find(companyId: string) {
    const connection = await prisma.openFinanceConnection.findUnique({ where: { company_id: companyId } });
    return connection && { ...connection, profile: connection.profile === 'PF' ? 'PF' as const : 'PJ' as const };
  }

  async getSource(companyId: string): Promise<OpenFinanceSource> {
    const settings = await prisma.openFinanceSettings.findUnique({ where: { company_id: companyId }, select: { source: true } });
    return settings?.source === 'meu-pluggy' ? 'meu-pluggy' : 'bank';
  }

  async setSource(companyId: string, source: OpenFinanceSource) {
    await prisma.openFinanceSettings.upsert({
      where: { company_id: companyId }, create: { company_id: companyId, source }, update: { source },
    });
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
    return prisma.$transaction(async (tx) => {
      const current = await tx.openFinanceConnection.findFirst({
        where: { id: connection.id, item_id: connection.item_id }, select: { company_id: true },
      });
      if (!current) return false;
      const removed = await tx.openFinanceConnection.deleteMany({
        where: { id: connection.id, item_id: connection.item_id },
      });
      if (removed.count !== 1) return false;
      // Sem isto, os lançamentos já vinculados voltariam como "Não lançado" na próxima conexão.
      if (connection.account_id) {
        await tx.transaction.updateMany({
          where: { company_id: current.company_id, open_finance_movement_id: { not: null } },
          data: { open_finance_movement_id: null },
        });
      }
      return true;
    });
  }
}
