'use server';

/**
 * Ações do assistente de IA que não são a conversa em si (esta é o Route
 * Handler `/api/ai/chat`): visibilidade do botão, estado inicial, opt-in da
 * empresa e exclusão das conversas.
 */
import { ForbiddenError, NotFoundError, ValidationError } from '@/core/errors/domain-errors';
import { checkQuota } from '@/infra/ai/usage-guard';
import { isAdminRole, resolveViewAccess, withTenant } from '@/infra/auth/session';
import { env, isAiChatConfigured } from '@/infra/config/env';
import { aiModels } from '@/infra/factories/ai-model-factory';
import prisma from '@/infra/database/prisma';
import {
  deleteUserConversation,
  deleteUserConversations,
  disableAiAssistant,
  enableAiAssistant,
  findAiSettings,
  listUserConversations,
  readAiUsage,
  readUserConversation,
} from '@/infra/repositories/prisma-ai-chat-repository';
import { type ActionResult, runAction } from '@/shared/actions/action-result';
import { AI_TERMS_VERSION } from '@/shared/data/ai-chat-terms';
import { occupancyDate } from '@/shared/utils/property-occupancy';
import type { ChatError, ConversationSummary, HistoryMessage } from '@/core/ai/types';

export interface AiChatStatus {
  /** Mostra o botão: configurado, com permissão e (habilitado ou é admin). */
  visible: boolean;
}

export interface AiChatBootstrap {
  enabled: boolean;
  /** Pode aceitar os termos e desligar o assistente. */
  isAdmin: boolean;
  companyName: string;
  suggestions: string[];
  /** Cota já esgotada ao abrir o painel. */
  limit: ChatError | null;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const isEnabled = (settings: { enabled: boolean; terms_version: string | null } | null) =>
  !!settings?.enabled && settings.terms_version === AI_TERMS_VERSION;

export async function getAiChatStatusAction(): Promise<ActionResult<AiChatStatus>> {
  return runAction(async () => {
    if (!isAiChatConfigured()) return { visible: false };
    return withTenant(async (session) => {
      if (!(await resolveViewAccess(session))('ai-assistant')) return { visible: false };
      if (!env.DEEPSEEK_API_KEY && !(await aiModels.current(session.company_id, session.id)).currentId) return { visible: false };
      return { visible: isAdminRole(session.role) || isEnabled(await findAiSettings(session.company_id)) };
    });
  });
}

/** Perguntas de exemplo montadas por contagens baratas, sem chamar o modelo. */
async function buildSuggestions(companyId: string, can: (resource: string) => boolean): Promise<string[]> {
  const today = occupancyDate();
  const inThirtyDays = new Date(today.getTime() + 30 * 86_400_000);
  const lastMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  const [ending, overdue, properties] = await Promise.all([
    can('leases') ? prisma.lease.count({
      where: { company_id: companyId, deleted_at: null, status: { not: 'CANCELED' }, end_date: { gte: today, lte: inThirtyDays } },
    }) : 0,
    can('leases') ? prisma.transaction.count({
      where: { company_id: companyId, deleted_at: null, status: 'PENDING', effective_date: { lt: today }, lease_id: { not: null } },
    }) : 0,
    can('dashboard') ? prisma.property.count({ where: { company_id: companyId, deleted_at: null } }) : 0,
  ]);
  return [
    ending ? 'Quais contratos vencem nos próximos 30 dias?' : '',
    overdue ? 'Quais aluguéis estão em atraso?' : '',
    can('financial-reports') ? `Quanto recebi de aluguéis em ${MONTHS[lastMonth.getUTCMonth()]} de ${lastMonth.getUTCFullYear()}?` : '',
    properties ? 'Quantos imóveis estão vagos hoje?' : '',
    can('leases') ? 'Quais são os contratos de maior aluguel?' : '',
  ].filter(Boolean).slice(0, 4);
}

export async function getAiChatBootstrapAction(): Promise<ActionResult<AiChatBootstrap>> {
  return runAction(() => withTenant(async (session) => {
    const access = await resolveViewAccess(session);
    if (!isAiChatConfigured() || !access('ai-assistant')) throw new ForbiddenError('Assistente indisponível para este usuário.');

    const [settings, company] = await Promise.all([
      findAiSettings(session.company_id),
      prisma.company.findUnique({ where: { id: session.company_id }, select: { name: true } }),
    ]);
    const enabled = isEnabled(settings);
    const today = occupancyDate();
    return {
      enabled,
      isAdmin: isAdminRole(session.role),
      companyName: company?.name ?? '',
      suggestions: enabled ? await buildSuggestions(session.company_id, access) : [],
      limit: enabled && settings
        ? checkQuota(settings, await readAiUsage(session.company_id, session.id, today), today)
        : null,
    };
  }));
}

export async function acceptAiTermsAction(termsVersion: string): Promise<ActionResult<null>> {
  return runAction(() => withTenant(async (session) => {
    if (!isAiChatConfigured() || !(await resolveViewAccess(session))('ai-assistant')) {
      throw new ForbiddenError('Assistente indisponível para este usuário.');
    }
    if (termsVersion !== AI_TERMS_VERSION) throw new ValidationError('Os termos mudaram. Recarregue a página.');
    await enableAiAssistant(session.company_id, session.id, AI_TERMS_VERSION);
    return null;
  }, { role: 'admin' }));
}

export async function disableAiAssistantAction(): Promise<ActionResult<null>> {
  return runAction(() => withTenant(async (session) => {
    await disableAiAssistant(session.company_id);
    return null;
  }, { role: 'admin' }));
}

/** Qualquer usuário apaga as próprias conversas, mesmo sem acesso ao assistente. */
export async function deleteMyAiConversationsAction(): Promise<ActionResult<{ deleted: number }>> {
  return runAction(() => withTenant(async (session) => ({
    deleted: await deleteUserConversations(session.company_id, session.id),
  })));
}

async function requireChatAccess(session: Parameters<typeof resolveViewAccess>[0]): Promise<void> {
  if (!isAiChatConfigured() || !(await resolveViewAccess(session))('ai-assistant')) {
    throw new ForbiddenError('Assistente indisponível para este usuário.');
  }
}

/** Conversas anteriores do próprio usuário nesta empresa. */
export async function listMyAiConversationsAction(): Promise<ActionResult<ConversationSummary[]>> {
  return runAction(() => withTenant(async (session) => {
    await requireChatAccess(session);
    return listUserConversations(session.company_id, session.id);
  }));
}

/** Reabre uma conversa anterior. Conversa de outra pessoa ou empresa dá "não encontrada". */
export async function openMyAiConversationAction(conversationId: string): Promise<ActionResult<HistoryMessage[]>> {
  return runAction(() => withTenant(async (session) => {
    await requireChatAccess(session);
    const messages = await readUserConversation(session.company_id, session.id, String(conversationId));
    if (!messages) throw new NotFoundError('Conversa não encontrada.');
    return messages;
  }));
}

export async function deleteMyAiConversationAction(conversationId: string): Promise<ActionResult<null>> {
  return runAction(() => withTenant(async (session) => {
    if (!(await deleteUserConversation(session.company_id, session.id, String(conversationId)))) {
      throw new NotFoundError('Conversa não encontrada.');
    }
    return null;
  }));
}
