'use server';

import { z } from 'zod';
import { DEEPSEEK_MODELS, ENV_PROFILE } from '@/core/ai/model-profiles';
import { ForbiddenError } from '@/core/errors/domain-errors';
import { readDeepSeekBalance } from '@/infra/ai/deepseek-account';
import { keyStorageReady } from '@/infra/ai/model-keys';
import { assertSuperAdmin, resolveViewAccess, withPermission } from '@/infra/auth/session';
import { aiModels } from '@/infra/factories/ai-model-factory';
import { runAction } from '@/shared/actions/action-result';
import { occupancyDate } from '@/shared/utils/property-occupancy';

const profileId = z.union([z.literal(ENV_PROFILE), z.string().uuid()]);
const registration = z.object({
  label: z.string().trim().min(2).max(60).refine(s => !/sk-|[\r\n]/i.test(s), 'Use um nome público sem a chave.'),
  model: z.enum(DEEPSEEK_MODELS),
  apiKey: z.string().trim().regex(/^[\x21-\x7e]{12,512}$/, 'Chave inválida.').optional(),
}).strict();

export async function getAiModelsAction() {
  return runAction(() => withPermission('settings', 'view', async session => {
    if (!(await resolveViewAccess(session))('ai-assistant')) return null;
    const current = await aiModels.current(session.company_id, session.id);
    if (session.role !== 'SUPER_ADMIN') return { ...current, admin: null };
    return { ...current, admin: {
      canStoreKeys: keyStorageReady(), usage: await aiModels.usage(session.company_id, occupancyDate()),
    } };
  }));
}

export async function chooseAiModelAction(input: unknown) {
  return runAction(() => withPermission('settings', 'view', async session => {
    if (!(await resolveViewAccess(session))('ai-assistant')) throw new ForbiddenError();
    await aiModels.choose(session.company_id, session.id, profileId.parse(input));
    return null;
  }));
}

export async function registerAiModelAction(input: unknown) {
  return runAction(() => withPermission('settings', 'edit', async session => {
    assertSuperAdmin(session);
    const { label, model, apiKey } = registration.parse(input);
    await aiModels.register(session.company_id, label, model, apiKey);
    return null;
  }));
}

export async function removeAiModelAction(input: unknown) {
  return runAction(() => withPermission('settings', 'delete', async session => {
    assertSuperAdmin(session);
    await aiModels.remove(session.company_id, z.string().uuid().parse(input));
    return null;
  }));
}

export async function getDeepSeekBalanceAction(input: unknown) {
  return runAction(() => withPermission('settings', 'view', async session => {
    assertSuperAdmin(session);
    const profile = await aiModels.resolve(session.company_id, session.id, profileId.parse(input));
    return readDeepSeekBalance(profile.apiKey, profile.model);
  }));
}
