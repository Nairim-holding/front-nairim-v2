/**
 * Leitura do que a Evolution API envia ao webhook.
 *
 * A pessoa conecta o próprio WhatsApp e pergunta na conversa com ela mesma
 * ("Mensagens para mim"). Só essa conversa interessa, e quem a identifica é a
 * marca `noteToSelf` da nossa imagem da Evolution (docker/evolution), nunca o
 * `remoteJid`: nele, uma mensagem para outra pessoa pode vir com o número da
 * própria pessoa. Sem a marca, nada é lido.
 *
 * Camada: core (funções puras).
 */

export interface IncomingMessage {
  id: string;
  /** Nulo quando veio áudio. */
  text: string | null;
  /** Epoch em ms. */
  sentAt: number;
}

export type ConnectionChange = { connected: true; phone: string | null } | { connected: false };

type Json = Record<string, unknown>;
const record = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {});
const string = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Toda resposta começa assim. Na conversa consigo mesmo os dois lados saem do
 * mesmo número: a assinatura mostra quem escreveu e impede o agente de responder
 * a outra resposta (ex.: o mesmo telefone conectado em dois ambientes).
 */
const SIGNATURE = '*Nairim*';
export const signed = (text: string) => `${SIGNATURE}\n${text}`;

const ONLY_LINK = /^https?:\/\/\S+$/i;

/** Foto, documento, link solto e mensagem encaminhada são anotações da pessoa, não perguntas. */
export function parseIncomingMessage(body: unknown): IncomingMessage | null {
  const event = record(body);
  if (string(event.event) !== 'messages.upsert') return null;
  const data = record(event.data);
  const key = record(data.key);
  const id = string(key.id);
  if (!id || key.noteToSelf !== true || key.fromMe !== true) return null;

  const outer = record(data.message);
  // Conversa com mensagens temporárias embrulha o conteúdo.
  const message = outer.ephemeralMessage ? record(record(outer.ephemeralMessage).message) : outer;
  const extended = record(message.extendedTextMessage);
  if (record(data.contextInfo).isForwarded || record(extended.contextInfo).isForwarded) return null;
  const text = (string(message.conversation) || string(extended.text)).trim();
  if (text ? text.startsWith(SIGNATURE) || ONLY_LINK.test(text) : !message.audioMessage) return null;

  return { id: id.slice(0, 64), text: text || null, sentAt: Number(data.messageTimestamp) * 1000 || 0 };
}

export function parseConnectionChange(body: unknown): ConnectionChange | null {
  const event = record(body);
  if (string(event.event) !== 'connection.update') return null;
  const data = record(event.data);
  const state = string(data.state);
  // "connecting" aparece em toda oscilação de rede: não muda o estado mostrado.
  if (state === 'open') return { connected: true, phone: phoneFromJid(string(data.wuid)) };
  if (state === 'close' || state === 'refused') return { connected: false };
  return null;
}

/** Telefone (só dígitos, com DDI). `null` quando o WhatsApp esconde o número. */
export function phoneFromJid(jid: string | null | undefined): string | null {
  return jid?.match(/^(\d{8,15})(?::\d+)?@s\.whatsapp\.net$/)?.[1] ?? null;
}

export type Command = 'new' | 'help';

export function parseCommand(text: string): Command | null {
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z ]/g, '').trim();
  if (plain === 'nova conversa') return 'new';
  if (plain === 'ajuda' || plain === 'menu') return 'help';
  return null;
}
