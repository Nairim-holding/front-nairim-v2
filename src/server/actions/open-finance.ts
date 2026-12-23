'use server';

import { z } from 'zod';
import { OPEN_FINANCE_SOURCES } from '@/core/entities/open-finance';
import { assertAdmin, resolveViewAccess, withPermission, withPermissions } from '@/infra/auth/session';
import { openFinanceUseCases, reconciliation } from '@/infra/factories/open-finance-factory';
import { openFinanceAdvisor } from '@/infra/ai/open-finance-advisor';
import { runAction } from '@/shared/actions/action-result';

const uuid = z.string().uuid();
const date = z.string().date();
const periodSchema = z.object({ start: date, end: date, cursor: z.string().min(1).max(2048).optional() })
  .refine(({ start, end }) => start <= end, 'A data inicial deve ser anterior ou igual à data final.');

/** Modo do Open Finance da empresa (grátis ou pago), escolhido em Configurações. */
export async function getOpenFinanceSettingsAction() {
  return runAction(() => withPermission('settings', 'view', ({ company_id }) =>
    openFinanceUseCases.getSettings(company_id)));
}

export async function saveOpenFinanceSourceAction(input: unknown) {
  return runAction(() => withPermission('settings', 'edit', session => {
    assertAdmin(session);
    return openFinanceUseCases.setSource(session.company_id, z.enum(OPEN_FINANCE_SOURCES).parse(input));
  }));
}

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
  return runAction(() => withPermission('financial-transactions', 'view', async session =>
    reconciliation.statement(session.company_id, periodSchema.parse(input), await resolveViewAccess(session))));
}

/** Busca os movimentos novos no banco. Não grava lançamento, por isso basta poder ver o extrato. */
export async function refreshOpenFinanceStatementAction() {
  return runAction(() => withPermission('financial-transactions', 'view', ({ company_id }) =>
    openFinanceUseCases.refresh(company_id)));
}

export async function getOpenFinanceRefreshAction() {
  return runAction(() => withPermission('financial-transactions', 'view', ({ company_id }) =>
    openFinanceUseCases.getRefresh(company_id)));
}

const id = z.string().min(1).max(200);
const reference = z.object({
  period: periodSchema, movementId: uuid, institutionId: id, amount: z.number().finite(), date,
});
const decision = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('link'), transactionId: id, version: z.string().datetime() }),
  z.object({ kind: z.literal('lease'), leaseId: id }).strict(),
  z.object({
    kind: z.literal('create'), description: z.string().trim().min(1).max(1000), eventDate: date,
    reviewedIds: z.array(id).max(1000),
    classification: z.object({
      category_id: id, subcategory_id: id.nullable(), center_id: id.nullable(), supplier_id: id.nullable(),
    }),
  }),
]);

export async function reviewOpenFinanceMovementAction(input: unknown) {
  return runAction(() => withPermission('financial-transactions', 'view', async session => {
    const access = await resolveViewAccess(session);
    return reconciliation.review(session.company_id, reference.parse(input), access,
      openFinanceAdvisor(session.company_id, session.id, access('ai-assistant')));
  }));
}

const ignoreInput = z.object({
  period: periodSchema, movementId: uuid, amount: z.number().finite(), date, ignored: z.boolean(),
}).strict();

/** "Ignorar" um movimento do extrato (ou desfazer). Mesma permissão de vincular. */
export async function ignoreOpenFinanceMovementAction(input: unknown) {
  return runAction(async () => {
    const { ignored, ...ref } = ignoreInput.parse(input);
    return withPermissions('financial-transactions', ['view', 'edit'], session =>
      reconciliation.ignore(session.company_id, ref, ignored));
  });
}

export async function confirmOpenFinanceMovementAction(input: unknown, choice: unknown) {
  return runAction(async () => {
    const data = decision.parse(choice);
    return withPermissions('financial-transactions', ['view', data.kind === 'create' ? 'create' : 'edit'], async session =>
      reconciliation.confirm(session.company_id, reference.parse(input), await resolveViewAccess(session), data));
  });
}
