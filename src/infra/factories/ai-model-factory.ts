import 'server-only';
import { randomUUID } from 'node:crypto';
import { ModelProfiles } from '@/core/ai/model-profiles';
import { verifyDeepSeekModel } from '@/infra/ai/deepseek-account';
import { openModelKey, sealModelKey } from '@/infra/ai/model-keys';
import { env } from '@/infra/config/env';
import { PrismaAiModelRepository } from '@/infra/repositories/prisma-ai-model-repository';

export const aiModels = new ModelProfiles({
  store: new PrismaAiModelRepository(), id: randomUUID,
  defaultKey: env.DEEPSEEK_API_KEY, defaultModel: env.DEEPSEEK_MODEL,
  verify: verifyDeepSeekModel, seal: sealModelKey, open: openModelKey,
});
