import 'server-only';
import type { ModelOption, ModelProfileStore } from '@/core/ai/model-profiles';
import prisma from '@/infra/database/prisma';

export class PrismaAiModelRepository implements ModelProfileStore {
  list(companyId: string, hasDefaultKey: boolean) {
    return prisma.aiModelProfile.findMany({
      where: { company_id: companyId, ...(!hasDefaultKey && { encrypted_api_key: { not: null } }) },
      select: { id: true, label: true, model: true }, orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });
  }

  async preferred(companyId: string, userId: string) {
    const row = await prisma.aiModelPreference.findFirst({
      where: { company_id: companyId, user_id: userId }, select: { profile_id: true },
    });
    return row?.profile_id ?? null;
  }

  async choose(companyId: string, userId: string, id: string | null) {
    const owner = { company_id: companyId, user_id: userId };
    if (!id) {
      await prisma.aiModelPreference.deleteMany({ where: owner });
      return;
    }
    await prisma.aiModelPreference.upsert({
      where: { company_id_user_id: owner },
      create: { ...owner, profile_id: id }, update: { profile_id: id },
    });
  }

  async add(companyId: string, profile: ModelOption, encryptedKey: string | null) {
    await prisma.aiModelProfile.create({
      data: { ...profile, company_id: companyId, encrypted_api_key: encryptedKey }, select: { id: true },
    });
  }

  async remove(companyId: string, id: string) {
    return (await prisma.aiModelProfile.deleteMany({ where: { id, company_id: companyId } })).count === 1;
  }

  secret(companyId: string, id: string) {
    return prisma.aiModelProfile.findFirst({
      where: { company_id: companyId, id }, select: { encrypted_api_key: true },
    });
  }

  async usage(companyId: string, today: Date) {
    const aggregate = async (start?: Date) => {
      const { _sum } = await prisma.aiUsageDaily.aggregate({
        where: { company_id: companyId, day: { gte: start, lte: today } },
        _sum: { cache_hit_tokens: true, cache_miss_tokens: true, output_tokens: true, llm_calls: true, cost_micros: true },
      });
      return {
        hits: _sum.cache_hit_tokens ?? 0, misses: _sum.cache_miss_tokens ?? 0, output: _sum.output_tokens ?? 0,
        calls: _sum.llm_calls ?? 0, costMicros: _sum.cost_micros ?? 0,
      };
    };
    const [day, month, total, settings] = await Promise.all([
      aggregate(today), aggregate(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))), aggregate(),
      prisma.aiSettings.findFirst({ where: { company_id: companyId }, select: { monthly_cost_cap_micros: true } }),
    ]);
    return { today: day, month, total, cap: settings?.monthly_cost_cap_micros ?? null };
  }
}
