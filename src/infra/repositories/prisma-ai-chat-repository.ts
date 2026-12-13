/**
 * Persistência do assistente de IA: histórico, referências, consumo e opt-in.
 *
 * Toda consulta leva `company_id` (e `user_id` quando é dado do usuário)
 * explícitos, além da injeção automática de tenant. Usa o client principal: o
 * role somente leitura do assistente não enxerga estas tabelas.
 *
 * Camada: infra.
 */
import type { ChatStore, ConversationState, NewChatMessage, StoredChatMessage, UsageDelta } from '@/core/ai/ports';
import type { EntityRef, RefEntityType } from '@/core/ai/pseudonymizer';
import type { LlmMessage } from '@/core/ai/llm-client';
import type { ConversationSummary, DataBlock, HistoryMessage, SourceRef } from '@/core/ai/types';
import { NotFoundError } from '@/core/errors/domain-errors';
import type { AiMessage, Prisma } from '@/generated/prisma/client';
import prisma from '@/infra/database/prisma';

const json = (value: unknown) => value as Prisma.InputJsonValue;

function toMessage(row: AiMessage): StoredChatMessage {
  return {
    id: row.id,
    seq: row.seq,
    role: row.role,
    payload: row.llm_payload as unknown as LlmMessage,
    clientMessageId: row.client_message_id ?? undefined,
    displayText: row.display_text ?? undefined,
    blocks: (row.display_blocks as unknown as DataBlock[] | null) ?? undefined,
    sources: (row.sources as unknown as SourceRef[] | null) ?? undefined,
    toolName: row.tool_name ?? undefined,
    toolRowCount: row.tool_row_count ?? undefined,
    answerKind: row.answer_kind ?? undefined,
    grounding: row.grounding ?? undefined,
    model: row.model ?? undefined,
    usage: {
      cacheHitTokens: row.cache_hit_tokens,
      cacheMissTokens: row.cache_miss_tokens,
      outputTokens: row.output_tokens,
    },
  };
}

function toRow(owner: { company_id: string; user_id: string; conversation_id: string }, message: NewChatMessage) {
  return {
    ...owner,
    seq: message.seq,
    role: message.role,
    llm_payload: json(message.payload),
    client_message_id: message.clientMessageId,
    display_text: message.displayText,
    display_blocks: message.blocks && json(message.blocks),
    sources: message.sources && json(message.sources),
    tool_name: message.toolName,
    tool_row_count: message.toolRowCount,
    answer_kind: message.answerKind,
    grounding: message.grounding,
    grounding_issues: message.groundingIssues && json(message.groundingIssues),
    model: message.model,
    cache_hit_tokens: message.usage?.cacheHitTokens ?? 0,
    cache_miss_tokens: message.usage?.cacheMissTokens ?? 0,
    output_tokens: message.usage?.outputTokens ?? 0,
    cost_micros: message.costMicros ?? 0,
    latency_ms: message.latencyMs,
    error_code: message.errorCode,
  };
}

export class PrismaAiChatStore implements ChatStore {
  constructor(
    private readonly companyId: string,
    private readonly userId: string,
    private readonly today: () => Date,
  ) {}

  private get owner() {
    return { company_id: this.companyId, user_id: this.userId };
  }

  async load(conversationId: string): Promise<ConversationState | null> {
    const conversation = await prisma.aiConversation.findFirst({
      where: { id: conversationId, ...this.owner },
      select: { id: true, history_start_seq: true },
    });
    if (!conversation) return null;
    const [messages, refs] = await Promise.all([
      prisma.aiMessage.findMany({ where: { conversation_id: conversation.id, ...this.owner }, orderBy: { seq: 'asc' } }),
      prisma.aiEntityRef.findMany({ where: { conversation_id: conversation.id, company_id: this.companyId } }),
    ]);
    return {
      id: conversation.id,
      historyStartSeq: conversation.history_start_seq,
      messages: messages.map(toMessage),
      refs: refs.map((ref): EntityRef => ({
        ref: ref.ref, entityType: ref.entity_type as RefEntityType, entityId: ref.entity_id, label: ref.label,
      })),
    };
  }

  async create(title: string, promptVersion: string): Promise<ConversationState> {
    const conversation = await prisma.aiConversation.create({
      data: { ...this.owner, title, prompt_version: promptVersion },
      select: { id: true },
    });
    return { id: conversation.id, historyStartSeq: 0, messages: [], refs: [] };
  }

  async append(conversationId: string, messages: NewChatMessage[], refs: EntityRef[] = []): Promise<StoredChatMessage[]> {
    return prisma.$transaction(async (tx) => {
      // Também confirma que a conversa é desta empresa e deste usuário.
      const touched = await tx.aiConversation.updateMany({
        where: { id: conversationId, ...this.owner },
        data: { last_message_at: new Date() },
      });
      if (!touched.count) throw new NotFoundError('Conversa não encontrada.');

      const owner = { ...this.owner, conversation_id: conversationId };
      const rows = await tx.aiMessage.createManyAndReturn({ data: messages.map((message) => toRow(owner, message)) });
      if (refs.length) {
        await tx.aiEntityRef.createMany({
          data: refs.map((ref) => ({
            company_id: this.companyId,
            conversation_id: conversationId,
            ref: ref.ref,
            entity_type: ref.entityType,
            entity_id: ref.entityId,
            label: ref.label,
          })),
          skipDuplicates: true,
        });
      }
      return rows.sort((a, b) => a.seq - b.seq).map(toMessage);
    });
  }

  async discard(conversationId: string, seqs: number[]): Promise<void> {
    await prisma.aiMessage.deleteMany({ where: { conversation_id: conversationId, ...this.owner, seq: { in: seqs } } });
  }

  async setHistoryStart(conversationId: string, seq: number): Promise<void> {
    await prisma.aiConversation.updateMany({
      where: { id: conversationId, ...this.owner },
      data: { history_start_seq: seq },
    });
  }

  async recordUsage(delta: UsageDelta): Promise<void> {
    const day = this.today();
    const values = {
      messages: delta.messages,
      llm_calls: delta.llmCalls,
      tool_calls: delta.toolCalls,
      cache_hit_tokens: delta.usage.cacheHitTokens,
      cache_miss_tokens: delta.usage.cacheMissTokens,
      output_tokens: delta.usage.outputTokens,
      cost_micros: delta.costMicros,
    };
    await prisma.aiUsageDaily.upsert({
      where: { company_id_user_id_day: { ...this.owner, day } },
      create: { ...this.owner, day, ...values },
      update: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { increment: value }])),
    });
  }
}

// ─── Configuração, consumo e retenção ────────────────────────────────────────

export function findAiSettings(companyId: string) {
  return prisma.aiSettings.findFirst({ where: { company_id: companyId } });
}

export async function enableAiAssistant(companyId: string, userId: string, termsVersion: string): Promise<void> {
  const accepted = { enabled: true, terms_version: termsVersion, terms_accepted_at: new Date(), terms_accepted_by: userId };
  await prisma.aiSettings.upsert({
    where: { company_id: companyId },
    create: { company_id: companyId, ...accepted },
    update: accepted,
  });
}

export async function disableAiAssistant(companyId: string): Promise<void> {
  await prisma.aiSettings.updateMany({ where: { company_id: companyId }, data: { enabled: false } });
}

export interface AiUsageSnapshot {
  userMessagesToday: number;
  /** Tokens fora do cache + saída: o que de fato custa. */
  userTokensToday: number;
  companyCostThisMonthMicros: number;
}

export async function readAiUsage(companyId: string, userId: string, today: Date): Promise<AiUsageSnapshot> {
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const [mine, month] = await Promise.all([
    prisma.aiUsageDaily.findFirst({ where: { company_id: companyId, user_id: userId, day: today } }),
    prisma.aiUsageDaily.aggregate({
      where: { company_id: companyId, day: { gte: monthStart } },
      _sum: { cost_micros: true },
    }),
  ]);
  return {
    userMessagesToday: mine?.messages ?? 0,
    userTokensToday: (mine?.cache_miss_tokens ?? 0) + (mine?.output_tokens ?? 0),
    companyCostThisMonthMicros: month._sum.cost_micros ?? 0,
  };
}

/** Conversas anteriores do usuário, da mais recente para a mais antiga. */
export async function listUserConversations(companyId: string, userId: string, limit = 30): Promise<ConversationSummary[]> {
  const rows = await prisma.aiConversation.findMany({
    where: { company_id: companyId, user_id: userId },
    orderBy: { last_message_at: 'desc' },
    take: limit,
    select: { id: true, title: true, last_message_at: true },
  });
  return rows.map((row) => ({ id: row.id, title: row.title, lastMessageAt: row.last_message_at.toISOString() }));
}

/**
 * Reabre uma conversa do próprio usuário: só pergunta e resposta final, com o
 * texto e as tabelas exatamente como foram exibidos. Mensagens de sistema,
 * chamadas de ferramenta e o que foi trocado com o modelo não saem daqui.
 */
export async function readUserConversation(
  companyId: string, userId: string, conversationId: string,
): Promise<HistoryMessage[] | null> {
  const owner = { company_id: companyId, user_id: userId };
  const conversation = await prisma.aiConversation.findFirst({ where: { id: conversationId, ...owner }, select: { id: true } });
  if (!conversation) return null;
  const rows = await prisma.aiMessage.findMany({
    where: { conversation_id: conversation.id, ...owner, role: { in: ['USER', 'ASSISTANT'] } },
    orderBy: { seq: 'asc' },
  });
  const messages: HistoryMessage[] = [];
  let clientMessageId = '';
  for (const row of rows) {
    if (row.role === 'USER') {
      clientMessageId = row.client_message_id ?? row.id;
      messages.push({
        id: row.id, role: 'user', text: row.display_text ?? '', blocks: [], sources: [], clientMessageId,
      });
    } else if (row.answer_kind) { // sem tipo = rodada intermediária de chamada de ferramenta
      messages.push({
        id: row.id,
        role: 'assistant',
        text: row.display_text ?? '',
        blocks: (row.display_blocks as unknown as DataBlock[] | null) ?? [],
        sources: (row.sources as unknown as SourceRef[] | null) ?? [],
        answerKind: row.answer_kind,
        grounding: row.grounding ?? undefined,
        clientMessageId,
      });
    }
  }
  return messages;
}

export async function deleteUserConversation(companyId: string, userId: string, conversationId: string): Promise<boolean> {
  const result = await prisma.aiConversation.deleteMany({ where: { id: conversationId, company_id: companyId, user_id: userId } });
  return result.count > 0;
}

/** Apaga as conversas do usuário na empresa (mensagens e referências em cascata). */
export async function deleteUserConversations(companyId: string, userId: string): Promise<number> {
  const result = await prisma.aiConversation.deleteMany({ where: { company_id: companyId, user_id: userId } });
  return result.count;
}

export async function deleteConversationsOlderThan(companyId: string, cutoff: Date): Promise<number> {
  const result = await prisma.aiConversation.deleteMany({
    where: { company_id: companyId, last_message_at: { lt: cutoff } },
  });
  return result.count;
}
