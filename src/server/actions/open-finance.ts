'use server';

import { z } from 'zod';
import { withPermission } from '@/infra/auth/session';
import { openFinanceUseCases } from '@/infra/factories/open-finance-factory';
import { runAction } from '@/shared/actions/action-result';

const uuid = z.string().uuid();
const date = z.string().date();
const periodSchema = z.object({ start: date, end: date, cursor: z.string().min(1).max(2048).optional() })
  .refine(({ start, end }) => start <= end, 'A data inicial deve ser anterior ou igual à data final.');

export async function getOpenFinanceConnectionAction() {
  return runAction(() => withPermission('financial-institutions', 'view', ({ company_id }) =>
    openFinanceUseCases.getConnection(company_id)));
}

export async function startOpenFinanceAction(input: unknown) {
  return runAction(() => withPermission('financial-institutions', 'edit', ({ company_id }) =>
    openFinanceUseCases.start(company_id, z.enum(['PF', 'PJ']).parse(input))));
}

export async function attachOpenFinanceItemAction(input: unknown) {
  return runAction(() => withPermission('financial-institutions', 'edit', ({ company_id }) =>
    openFinanceUseCases.attach(company_id, uuid.parse(input))));
}

export async function selectOpenFinanceAccountAction(input: unknown) {
  return runAction(() => withPermission('financial-institutions', 'edit', ({ company_id }) =>
    openFinanceUseCases.selectAccount(company_id, uuid.parse(input))));
}

export async function disconnectOpenFinanceAction() {
  return runAction(() => withPermission('financial-institutions', 'edit', ({ company_id }) =>
    openFinanceUseCases.disconnect(company_id)));
}

export async function getOpenFinanceStatementAction(input: unknown) {
  return runAction(() => withPermission('financial-transactions', 'view', ({ company_id }) =>
    openFinanceUseCases.getStatement(company_id, periodSchema.parse(input))));
}
