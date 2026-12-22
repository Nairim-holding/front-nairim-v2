'use server';

/**
 * Agente do WhatsApp visto pela tela: cada pessoa conecta o próprio número. A
 * conversa em si chega pelo webhook.
 */
import { randomBytes } from 'node:crypto';
import { ConflictError, ForbiddenError, NotFoundError } from '@/core/errors/domain-errors';
import type { DecodedSessionToken } from '@/core/cryptography/token-signer';
import { isAdminRole, resolveViewAccess, withTenant } from '@/infra/auth/session';
import { isWhatsappAgentConfigured } from '@/infra/config/env';
import { findAiSettings } from '@/infra/repositories/prisma-ai-chat-repository';
import {
  findConnection, listConnections, removeConnection, setConnected, startConnection,
} from '@/infra/repositories/prisma-whatsapp-repository';
import {
  connectedPhone, createInstance, deleteInstance, EvolutionError, instanceState, readQrCode,
} from '@/infra/whatsapp/evolution-client';
import { registerConnection } from '@/server/services/whatsapp-agent';
import { type ActionResult, runAction } from '@/shared/actions/action-result';
import { isAiEnabled } from '@/shared/data/ai-chat-terms';

export interface WhatsappStatus {
  /** Mostra o ícone: recurso ligado, com permissão, e assistente habilitado (o admin vê antes, para habilitar). */
  visible: boolean;
  connected: boolean;
}

export interface WhatsappPerson {
  userId: string;
  name: string;
  phone: string;
  connected: boolean;
}

export interface WhatsappPanelData {
  isAdmin: boolean;
  aiEnabled: boolean;
  /** `unavailable`: o serviço do WhatsApp não respondeu; vale o último estado conhecido do número. */
  status: 'none' | 'pairing' | 'reconnecting' | 'connected' | 'disconnected' | 'unavailable';
  phone: string | null;
  /** Só durante o pareamento. */
  qrCode: string | null;
  /** Outras pessoas da empresa com o WhatsApp conectado. Só para administradores. */
  others: WhatsappPerson[];
}

async function requireAccess(session: DecodedSessionToken): Promise<void> {
  if (!isWhatsappAgentConfigured() || !(await resolveViewAccess(session))('ai-assistant')) {
    throw new ForbiddenError('Agente do WhatsApp indisponível para este usuário.');
  }
}

/** Falha do serviço vira uma frase clara, sem detalhe técnico. */
async function reaching<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof EvolutionError)) throw error;
    console.error('[whatsapp] Evolution', { message: error.message });
    throw new ConflictError('O serviço do WhatsApp não respondeu. Tente de novo em instantes.');
  }
}

export async function getWhatsappStatusAction(): Promise<ActionResult<WhatsappStatus>> {
  return runAction(async () => {
    const hidden = { visible: false, connected: false };
    if (!isWhatsappAgentConfigured()) return hidden;
    return withTenant(async (session) => {
      if (!(await resolveViewAccess(session))('ai-assistant')) return hidden;
      const [settings, connection] = await Promise.all([
        findAiSettings(session.company_id), findConnection(session.company_id, session.id),
      ]);
      const enabled = isAiEnabled(settings);
      return { visible: enabled || isAdminRole(session.role), connected: enabled && !!connection?.connected };
    });
  });
}

async function readConnection(session: DecodedSessionToken): Promise<Pick<WhatsappPanelData, 'status' | 'phone' | 'qrCode'>> {
  const connection = await findConnection(session.company_id, session.id);
  if (!connection) return { status: 'none', phone: null, qrCode: null };
  const instance = connection.instance_name;
  try {
    const state = await instanceState(instance);
    if (state === 'open') {
      const phone = connection.phone ?? await connectedPhone(instance);
      // O webhook costuma avisar antes; aqui é a garantia de que o painel não fica para trás.
      if (phone && !connection.connected) await registerConnection(connection, phone);
      return { status: phone ? 'connected' : 'reconnecting', phone, qrCode: null };
    }
    if (state === 'connecting') {
      // Já teve número: é a Evolution refazendo a conexão, sem novo QR Code.
      if (connection.phone) return { status: 'reconnecting', phone: connection.phone, qrCode: null };
      return { status: 'pairing', phone: null, qrCode: await readQrCode(instance) };
    }
    await setConnected(connection, false);
    return { status: 'disconnected', phone: connection.phone, qrCode: null };
  } catch (error) {
    if (!(error instanceof EvolutionError)) throw error;
    console.error('[whatsapp] Evolution', { message: error.message });
    return { status: 'unavailable', phone: connection.phone, qrCode: null };
  }
}

export async function getWhatsappPanelAction(): Promise<ActionResult<WhatsappPanelData>> {
  return runAction(() => withTenant(async (session) => {
    await requireAccess(session);
    const isAdmin = isAdminRole(session.role);
    const [settings, mine, connections] = await Promise.all([
      findAiSettings(session.company_id),
      readConnection(session),
      isAdmin ? listConnections(session.company_id) : [],
    ]);
    return {
      isAdmin,
      aiEnabled: isAiEnabled(settings),
      ...mine,
      others: connections.flatMap((item) => (item.user_id === session.id || !item.phone ? []
        : [{ userId: item.user_id, name: item.user.name, phone: item.phone, connected: item.connected }])),
    };
  }));
}

/** Cria uma instância nova e deixa o QR Code pronto para o painel. Exige o aceite do aviso. */
export async function connectWhatsappAction(accepted: boolean): Promise<ActionResult<null>> {
  return runAction(() => withTenant(async (session) => {
    await requireAccess(session);
    if (accepted !== true) throw new ConflictError('Leia e aceite o aviso antes de conectar o número.');
    const { company_id: companyId, id: userId } = session;
    if (!isAiEnabled(await findAiSettings(companyId))) throw new ConflictError('O assistente de dados não está habilitado nesta empresa.');
    return reaching(async () => {
      const previous = await findConnection(companyId, userId);
      if (previous && await instanceState(previous.instance_name) === 'open') return null;
      const instance = `nairim-${randomBytes(12).toString('hex')}`;
      // A instância nasce sem número: se algo falhar daqui em diante, nada fica ligado ao WhatsApp da pessoa.
      await createInstance(instance);
      await startConnection(companyId, userId, instance);
      await readQrCode(instance);
      if (previous) await deleteInstance(previous.instance_name).catch(() => { /* instância morta, sem número */ });
      return null;
    });
  }));
}

/** Sem `userId`, desconecta o próprio número (sempre permitido). O de outra pessoa, só administrador. */
export async function disconnectWhatsappAction(userId?: string): Promise<ActionResult<null>> {
  return runAction(() => withTenant(async (session) => {
    const target = userId ? String(userId) : session.id;
    if (target !== session.id && !isAdminRole(session.role)) throw new ForbiddenError('Só um administrador desconecta outra pessoa.');
    const connection = await findConnection(session.company_id, target);
    if (!connection) throw new NotFoundError('Conexão não encontrada.');
    await reaching(() => deleteInstance(connection.instance_name));
    await removeConnection(connection);
    return null;
  }));
}
