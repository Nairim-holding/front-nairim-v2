/**
 * Agente do WhatsApp: a pessoa conecta o próprio número, pergunta na conversa
 * com ela mesma e recebe ali a resposta do mesmo assistente da tela, com as
 * mesmas permissões, cotas e ferramentas somente leitura.
 *
 * A empresa e a pessoa vêm da instância que recebeu a mensagem: é o WhatsApp de
 * quem leu o QR Code na própria sessão. Nada do texto muda esse escopo, e o
 * agente só escreve para o número conectado.
 *
 * Camada: server.
 */
import 'server-only';
import { sendChatMessage } from '@/core/ai/use-cases/send-chat-message';
import { AI_CHAT_MAX_INPUT, type ChatError, type ChatStreamEvent, type DataBlock } from '@/core/ai/types';
import type { DecodedSessionToken } from '@/core/cryptography/token-signer';
import { NotFoundError, UnauthorizedError, ValidationError } from '@/core/errors/domain-errors';
import { parseCommand, signed, type IncomingMessage } from '@/core/whatsapp/incoming';
import { renderAnswer } from '@/core/whatsapp/render';
import { validateLiveSession } from '@/infra/auth/live-session';
import { env } from '@/infra/config/env';
import { runWithAuditActor } from '@/infra/database/audit-context';
import prisma from '@/infra/database/prisma';
import { runWithTenant } from '@/infra/database/tenant-context';
import { aiTenantKey, openChatTurn } from '@/infra/factories/ai-chat-factory';
import {
  claimPhone, findConnection, findRecentConversation, findSamePhone, removeConnection, setConnected, setConversation, type AgentInstance,
} from '@/infra/repositories/prisma-whatsapp-repository';
import { deleteInstance, sendText } from '@/infra/whatsapp/evolution-client';

/** Mensagem guardada enquanto o número esteve fora do ar não é mais uma pergunta atual. */
const MAX_AGE_MS = 10 * 60_000;
/** Depois disso, a próxima pergunta começa outra conversa. */
const CONVERSATION_IDLE_MS = 6 * 3_600_000;
const MAX_WAITING = 3;

const TEXT = {
  noAccess: 'Seu acesso ao Nairim não está liberado agora (conta inativa, sem acesso a esta empresa ou fora do horário permitido). Fale com o administrador.',
  onlyText: 'Por enquanto só entendo mensagens de texto. Escreva a sua pergunta.',
  tooLong: `A pergunta passou de ${AI_CHAT_MAX_INPUT.toLocaleString('pt-BR')} caracteres. Envie um texto menor.`,
  newConversation: 'Pronto, começamos uma nova conversa. O que você quer consultar?',
  tooMany: 'Ainda estou respondendo às mensagens anteriores. Aguarde um instante e envie de novo.',
  modelUnavailable: 'O modelo de IA está indisponível. Confira a seleção em Configurações.',
  failure: 'Não foi possível responder. Nenhum dado foi alterado. Tente de novo.',
  help: [
    'Eu consulto os dados da sua empresa no Nairim. Não cadastro, altero nem excluo nada.',
    '',
    'Exemplos:',
    '• Quais contratos vencem nos próximos 30 dias?',
    '• Quais aluguéis estão em atraso?',
    '• Quanto recebi de aluguéis no mês passado?',
    '',
    'Envie *nova conversa* para mudar de assunto.',
  ].join('\n'),
};

// ─── Memória do processo (o app roda em uma instância, como em usage-guard) ──

interface AgentMemory {
  seen: Map<string, number>;
  queues: Map<string, { tail: Promise<void>; size: number }>;
}
const globalForAgent = globalThis as unknown as { whatsappAgent?: AgentMemory };
const memory: AgentMemory = globalForAgent.whatsappAgent ??= { seen: new Map(), queues: new Map() };

export function resetWhatsappAgent(): void {
  memory.seen.clear();
  memory.queues.clear();
}

/** A Evolution pode entregar a mesma mensagem mais de uma vez. */
function alreadySeen(key: string, now: number): boolean {
  if (memory.seen.has(key)) return true;
  if (memory.seen.size > 2000) {
    for (const [id, time] of memory.seen) if (now - time > MAX_AGE_MS) memory.seen.delete(id);
  }
  memory.seen.set(key, now);
  return false;
}

/** Uma resposta por vez, na ordem: no WhatsApp é comum mandar duas mensagens seguidas. */
async function inOrder(key: string, task: () => Promise<void>): Promise<boolean> {
  const queue = memory.queues.get(key) ?? { tail: Promise.resolve(), size: 0 };
  if (queue.size >= MAX_WAITING) return false;
  queue.size++;
  memory.queues.set(key, queue);
  const run = queue.tail.then(task);
  queue.tail = run.catch(() => undefined);
  try {
    await run;
  } finally {
    if (--queue.size === 0) memory.queues.delete(key);
  }
  return true;
}

// ─── Entrada ─────────────────────────────────────────────────────────────────

/** Só metadados no log: nunca telefone, pergunta ou resposta. */
function logFailure(companyId: string, step: string, error: unknown): void {
  const detail = error as { name?: string; code?: string; status?: number };
  console.error('[whatsapp] falha', { step, company: companyId, error: detail?.name, code: detail?.code, status: detail?.status });
}

/**
 * O número foi conectado. Na primeira vez, encerra outras conexões do mesmo
 * telefone (senão todas responderiam) e avisa a pessoa na conversa dela.
 * O webhook e o painel podem perceber juntos: só um dos dois segue.
 */
export async function registerConnection(agent: AgentInstance, phone: string): Promise<void> {
  const inCompany = <T>(target: AgentInstance, task: () => Promise<T>) => runWithTenant(target.company_id, task);
  if (!(await inCompany(agent, () => claimPhone(agent, phone)))) return inCompany(agent, () => setConnected(agent, true));
  for (const other of await findSamePhone(phone, agent.instance_name)) {
    try {
      await deleteInstance(other.instance_name);
      await inCompany(other, () => removeConnection(other));
    } catch (error) {
      logFailure(other.company_id, 'conexão anterior', error);
    }
  }
  try {
    const session = await liveSession(agent.company_id, agent.user_id);
    if (!session) return;
    const company = await prisma.company.findUnique({ where: { id: agent.company_id }, select: { name: true } });
    await sendText(agent.instance_name, phone, signed(
      `Pronto, ${session.name.split(' ')[0]}! Eu respondo aqui, na sua conversa com você mesmo, sobre os dados de ${company?.name ?? 'sua empresa'}.\n\n${TEXT.help}\n\n`
      + '_Tudo o que você escrever nesta conversa vira pergunta, inclusive anotações. Fotos, links e mensagens encaminhadas são ignorados._',
    ));
  } catch (error) {
    logFailure(agent.company_id, 'boas-vindas', error);
  }
}

export async function receiveWhatsappMessage(agent: AgentInstance, message: IncomingMessage, now = Date.now()): Promise<void> {
  if (now - message.sentAt > MAX_AGE_MS || alreadySeen(`${agent.instance_name}:${message.id}`, now)) return;
  try {
    await runWithTenant(agent.company_id, async () => {
      const accepted = await inOrder(agent.instance_name, () => runWithTenant(agent.company_id, () => answer(agent, message)));
      if (accepted) return;
      const connection = await currentConnection(agent);
      if (connection) await sendText(agent.instance_name, connection.phone, signed(TEXT.tooMany));
    });
  } catch (error) {
    logFailure(agent.company_id, 'mensagem', error);
  }
}

/** Nula se a pessoa desconectou ou conectou de novo depois de a mensagem chegar. */
async function currentConnection(agent: AgentInstance) {
  const connection = await findConnection(agent.company_id, agent.user_id);
  return connection?.phone && connection.instance_name === agent.instance_name ? { ...connection, phone: connection.phone } : null;
}

/** Mesma validação de uma sessão da tela: conta ativa, empresa liberada e horário permitido. */
async function liveSession(companyId: string, userId: string): Promise<DecodedSessionToken | null> {
  const iat = Math.floor(Date.now() / 1000);
  try {
    // Nome, e-mail e papel são substituídos pelos do banco.
    return await validateLiveSession({ id: userId, company_id: companyId, name: 'WhatsApp', email: 'whatsapp', role: 'DEFAULT', iat, exp: iat + 300 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return null;
    throw error;
  }
}

// ─── Resposta ────────────────────────────────────────────────────────────────

function explain(error: ChatError): string {
  if (!error.resetAt || error.code !== 'QUOTA_EXCEEDED') return error.message;
  const when = new Date(error.resetAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  return `${error.message} Libera em ${when}.`;
}

async function answer(agent: AgentInstance, message: IncomingMessage): Promise<void> {
  const companyId = agent.company_id;
  const connection = await currentConnection(agent);
  if (!connection) return;
  const reply = (text: string) => sendText(agent.instance_name, connection.phone, signed(text));
  const session = await liveSession(companyId, agent.user_id);
  if (!session) return reply(TEXT.noAccess);

  return runWithAuditActor(session, async () => {
    if (!message.text) return reply(TEXT.onlyText);
    if (message.text.length > AI_CHAT_MAX_INPUT) return reply(TEXT.tooLong);
    const command = parseCommand(message.text);
    if (command === 'help') return reply(TEXT.help);
    if (command === 'new') {
      await setConversation(agent, null);
      return reply(TEXT.newConversation);
    }

    let messages: string[];
    try {
      const turn = await openChatTurn(session);
      if ('error' in turn) return reply(explain(turn.error));
      try {
        const since = new Date(Date.now() - CONVERSATION_IDLE_MS);
        const conversationId = await findRecentConversation(companyId, session.id, connection.conversation_id, since);
        const blocks: DataBlock[] = [];
        let maskedInput: string[] = [];
        let current = conversationId;
        let last: Extract<ChatStreamEvent, { type: 'final' | 'error' }> | null = null;
        await sendChatMessage(
          { conversationId, text: message.text, clientMessageId: message.id, userKey: aiTenantKey(companyId) },
          turn.deps,
          (event) => {
            if (event.type === 'meta') ({ conversationId: current, maskedInput } = event);
            else if (event.type === 'data') blocks.push(event.block);
            else if (event.type === 'final' || event.type === 'error') last = event;
          },
        );
        if (current !== connection.conversation_id) await setConversation(agent, current);
        const result = last as Extract<ChatStreamEvent, { type: 'final' | 'error' }> | null;
        messages = !result ? [TEXT.failure]
          : result.type === 'error' ? [explain(result)]
            : renderAnswer({ ...result, blocks, maskedInput }, env.BASE_URL.startsWith('https://') ? env.BASE_URL.replace(/\/+$/, '') : null);
      } finally {
        turn.release();
      }
    } catch (error) {
      logFailure(companyId, 'resposta', error);
      messages = [error instanceof NotFoundError || error instanceof ValidationError ? TEXT.modelUnavailable : TEXT.failure];
    }
    for (const text of messages) await reply(text);
  });
}
