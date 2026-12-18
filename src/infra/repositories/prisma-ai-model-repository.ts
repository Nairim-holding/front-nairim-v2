import 'server-only';
import type { DailyUsage, ModelOption, ModelProfileStore, StoredProfile } from '@/core/ai/model-profiles';
import { isAiProvider } from '@/core/ai/providers';
import prisma from '@/infra/database/prisma';

const DAY = 86_400_000;

export class PrismaAiModelRepository implements ModelProfileStore {
  async list(companyId: string, hasDefaultKey: boolean): Promise<ModelOption[]> {
    const rows = await prisma.aiModelProfile.findMany({
      where: { company_id: companyId, ...(!hasDefaultKey && { encrypted_api_key: { not: null } }) },
      select: { id: true, label: true, model: true, provider: true, input_price_micros: true },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });
    return rows.flatMap(({ input_price_micros, provider, ...row }) => isAiProvider(provider)
      ? [{ ...row, provider, priced: provider === 'deepseek' || input_price_micros !== null }] : []);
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

  async add(companyId: string, { id, label, model, provider, baseUrl, price }: StoredProfile, encryptedKey: string | null) {
    await prisma.aiModelProfile.create({
      data: {
        id, label, model, provider, base_url: baseUrl, company_id: companyId, encrypted_api_key: encryptedKey,
        input_price_micros: price?.input ?? null, output_price_micros: price?.output ?? null,
      },
      select: { id: true },
    });
  }

  async remove(companyId: string, id: string) {
    return (await prisma.aiModelProfile.deleteMany({ where: { id, company_id: companyId } })).count === 1;
  }

  secret(companyId: string, id: string) {
    return prisma.aiModelProfile.findFirst({
      where: { company_id: companyId, id },
      select: { encrypted_api_key: true, provider: true, base_url: true, input_price_micros: true, output_price_micros: true },
    });
  }

  /** Últimos 30 dias (fuso de Brasília), com zero nos dias sem uso. */
  private async daily(companyId: string, today: Date): Promise<DailyUsage[]> {
    const start = new Date(today.getTime() - 29 * DAY);
    const rows = await prisma.aiUsageDaily.groupBy({
      by: ['day'], where: { company_id: companyId, day: { gte: start, lte: today } },
      _sum: { cache_hit_tokens: true, cache_miss_tokens: true, output_tokens: true, cost_micros: true },
    });
    const byDay = new Map(rows.map(row => [row.day.toISOString().slice(0, 10), row._sum]));
    return Array.from({ length: 30 }, (_, i) => {
      const day = new Date(start.getTime() + i * DAY).toISOString().slice(0, 10);
      const sum = byDay.get(day);
      return {
        day, costMicros: sum?.cost_micros ?? 0,
        tokens: (sum?.cache_hit_tokens ?? 0) + (sum?.cache_miss_tokens ?? 0) + (sum?.output_tokens ?? 0),
      };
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
    const [day, month, total, settings, daily] = await Promise.all([
      aggregate(today), aggregate(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))), aggregate(),
      prisma.aiSettings.findFirst({ where: { company_id: companyId }, select: { monthly_cost_cap_micros: true } }),
      this.daily(companyId, today),
    ]);
    return { today: day, month, total, cap: settings?.monthly_cost_cap_micros ?? null, daily };
  }
}
