/**
 * WhatsApp de cada pessoa conectado ao agente. `company_id` vai explícito em
 * toda consulta, além da injeção automática de tenant.
 *
 * Camada: infra.
 */
import prisma from '@/infra/database/prisma';
import { tenantStorage } from '@/infra/database/tenant-context';

/** A empresa e a pessoa donas de uma instância da Evolution. */
export interface AgentInstance { company_id: string; user_id: string; instance_name: string }
const AGENT = { company_id: true, user_id: true, instance_name: true } as const;

// ─── Fora do contexto de empresa ─────────────────────────────────────────────

/** É esta consulta que descobre a empresa e a pessoa do webhook. */
export function findConnectionByInstance(instance: string): Promise<AgentInstance | null> {
  return tenantStorage.exit(async () => prisma.whatsappConnection.findUnique({ where: { instance_name: instance }, select: AGENT }));
}

/** Outras conexões do mesmo telefone, em qualquer empresa. */
export function findSamePhone(phone: string, exceptInstance: string): Promise<AgentInstance[]> {
  return tenantStorage.exit(async () => prisma.whatsappConnection.findMany({ where: { phone, instance_name: { not: exceptInstance } }, select: AGENT }));
}

// ─── Conexão da pessoa ───────────────────────────────────────────────────────

export function findConnection(companyId: string, userId: string) {
  return prisma.whatsappConnection.findFirst({ where: { company_id: companyId, user_id: userId } });
}

/** Conexões da empresa que chegaram a ter um número. */
export function listConnections(companyId: string) {
  return prisma.whatsappConnection.findMany({
    where: { company_id: companyId, phone: { not: null } },
    orderBy: { user: { name: 'asc' } },
    select: { user_id: true, phone: true, connected: true, user: { select: { name: true } } },
  });
}

/** Novo pareamento: troca a instância e registra o aceite do aviso. */
export async function startConnection(companyId: string, userId: string, instance: string): Promise<void> {
  const data = { instance_name: instance, connected: false, phone: null, terms_accepted_at: new Date() };
  await prisma.whatsappConnection.upsert({
    where: { company_id_user_id: { company_id: companyId, user_id: userId } },
    create: { company_id: companyId, user_id: userId, ...data },
    update: data,
  });
}

/** `true` só na primeira vez que a instância recebe um número, mesmo com chamadas simultâneas. */
export async function claimPhone(agent: AgentInstance, phone: string): Promise<boolean> {
  const claimed = await prisma.whatsappConnection.updateMany({
    where: { company_id: agent.company_id, instance_name: agent.instance_name, phone: null },
    data: { connected: true, phone },
  });
  return claimed.count > 0;
}

/** Só grava quando muda: cada escrita vira registro de auditoria. */
export async function setConnected(agent: AgentInstance, connected: boolean): Promise<void> {
  await prisma.whatsappConnection.updateMany({
    where: { company_id: agent.company_id, instance_name: agent.instance_name, connected: !connected, phone: { not: null } },
    data: { connected },
  });
}

export async function removeConnection(agent: AgentInstance): Promise<void> {
  await prisma.whatsappConnection.deleteMany({ where: { company_id: agent.company_id, instance_name: agent.instance_name } });
}

// ─── Conversa ────────────────────────────────────────────────────────────────

export async function setConversation(agent: AgentInstance, conversationId: string | null): Promise<void> {
  await prisma.whatsappConnection.updateMany({
    where: { company_id: agent.company_id, instance_name: agent.instance_name },
    data: { conversation_id: conversationId },
  });
}

/** A conversa em andamento, se ainda existir e tiver sido usada desde `since`. */
export async function findRecentConversation(
  companyId: string, userId: string, conversationId: string | null, since: Date,
): Promise<string | null> {
  if (!conversationId) return null;
  const conversation = await prisma.aiConversation.findFirst({
    where: { id: conversationId, company_id: companyId, user_id: userId, last_message_at: { gte: since } },
    select: { id: true },
  });
  return conversation?.id ?? null;
}
