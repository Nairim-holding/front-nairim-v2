'use server';

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { logsCollection, logsDatabase } from '@/infra/database/mongodb';
import prisma from '@/infra/database/prisma';
import { runOnCentralDatabase } from '@/infra/database/central-context';
import { locateCompanyDatabase } from '@/infra/company-databases/registry';
import { assertAdmin, withPermission } from '@/infra/auth/session';
import { runAction } from '@/shared/actions/action-result';
import { ValidationError } from '@/core/errors/domain-errors';
import { buildLogSelection, logSelectionSchema, type LogSelection } from '@/shared/validators/log-management';

interface PurgePreview {
  _id: string;
  company_id: string;
  user_id: string;
  selection: LogSelection;
  cutoff: Date;
  count: number;
  expires_at: Date;
}

export async function logStorageStatusAction() {
  return runAction(() => withPermission('audit-logs', 'view', async session => {
    assertAdmin(session);
    const stats = await (await logsDatabase()).command({ dbStats: 1, scale: 1 });
    const databaseSizeBytes = Number(
      stats.totalSize
      ?? (Number(stats.storageSize ?? 0) + Number(stats.indexSize ?? 0)),
    );
    return { databaseSizeBytes };
  }));
}

export async function previewLogPurgeAction(input: unknown) {
  return runAction(() => withPermission('audit-logs', 'delete', async session => {
    assertAdmin(session);
    const selection = logSelectionSchema.parse(input);
    const cutoff = new Date();
    const count = await (await logsCollection()).countDocuments(buildLogSelection(session.company_id, selection, cutoff));
    const previews = (await logsDatabase()).collection<PurgePreview>('purge_previews');
    await previews.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });
    const token = randomUUID();
    await previews.insertOne({ _id: token, company_id: session.company_id, user_id: session.id,
      selection, cutoff, count, expires_at: new Date(cutoff.getTime() + 10 * 60000) });
    return { token, count };
  }));
}

/**
 * Fila vazia e entregador parado enquanto `work` roda: um log já reconhecido não
 * volta depois da limpeza. A trava é a mesma do entregador (worker/logs) e vale
 * para o banco do contexto.
 */
function withDeliveriesPaused<T>(companyId: string, work: () => Promise<T>): Promise<T> {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(739182406)`;
    const pending = await tx.auditLogOutbox.count({ where: { company_id: companyId } });
    if (pending) throw new ValidationError('Há logs aguardando transferência. Aguarde a sincronização e tente novamente.');
    return work();
  }, { timeout: 60000, maxWait: 10000 });
}

export async function purgeLogsAction(input: unknown) {
  return runAction(() => withPermission('audit-logs', 'delete', async session => {
    assertAdmin(session);
    const { token } = z.object({ token: z.string().uuid(), confirmation: z.literal('EXCLUIR LOGS') }).parse(input);
    const previews = (await logsDatabase()).collection<PurgePreview>('purge_previews');
    const purge = async () => {
      const preview = await previews.findOne({ _id: token, company_id: session.company_id, user_id: session.id, expires_at: { $gt: new Date() } });
      if (!preview) throw new ValidationError('Confirmação expirada ou já utilizada. Confira a quantidade novamente.');
      const logs = await logsCollection();
      const query = buildLogSelection(session.company_id, preview.selection, preview.cutoff);
      if (await logs.countDocuments(query) !== preview.count) throw new ValidationError('A seleção mudou. Confira a quantidade novamente.');
      const result = await logs.deleteMany(query, { writeConcern: { w: 'majority', j: true } });
      await previews.deleteOne({ _id: token });
      return { deleted: result.deletedCount };
    };
    // Empresa com banco próprio tem duas filas: a dele e a do central (usuários, marca).
    const inCentral = () => runOnCentralDatabase(() => withDeliveriesPaused(session.company_id, purge));
    return await locateCompanyDatabase(session.company_id) ? withDeliveriesPaused(session.company_id, inCentral) : inCentral();
  }));
}
