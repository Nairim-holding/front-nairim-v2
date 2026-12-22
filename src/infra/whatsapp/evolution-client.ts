/**
 * Cliente da Evolution API v2.3.7 com os ajustes de docker/evolution. Cada
 * pessoa conectada tem a própria instância; a chave global fica só no servidor.
 *
 * Camada: infra.
 */
import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { phoneFromJid } from '@/core/whatsapp/incoming';
import { env } from '@/infra/config/env';

const TIMEOUT_MS = 20_000;
const EVENTS = ['MESSAGES_UPSERT', 'CONNECTION_UPDATE'];

export class EvolutionError extends Error {
  constructor(readonly status: number | null, operation: string) {
    super(`Evolution API: falha em ${operation}${status ? ` (${status})` : ''}.`);
    this.name = 'EvolutionError';
  }
}

type Json = Record<string, unknown>;
const record = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {});

/** O erro nunca leva corpo nem chave: só operação e status. */
async function call(method: string, path: string, operation: string, body?: object, timeout = TIMEOUT_MS): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(env.EVOLUTION_API_URL + path, {
      method,
      headers: { apikey: env.EVOLUTION_API_KEY, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
      cache: 'no-store',
    });
  } catch {
    throw new EvolutionError(null, operation);
  }
  if (!response.ok) throw new EvolutionError(response.status, operation);
  return response.json().catch(() => null);
}

// ─── Webhook ─────────────────────────────────────────────────────────────────

/** Segredo próprio de cada instância, derivado da chave global (nada a guardar). */
function webhookToken(instance: string): string {
  return createHmac('sha256', env.EVOLUTION_API_KEY).update(`nairim-webhook:${instance}`).digest('hex');
}

export function isWebhookAuthorized(instance: string, authorization: string | null): boolean {
  const expected = Buffer.from(`Bearer ${webhookToken(instance)}`);
  const provided = Buffer.from(authorization ?? '');
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

// ─── Instância ───────────────────────────────────────────────────────────────

export type InstanceState = 'open' | 'connecting' | 'close';

/** `close` também quando a instância não existe mais. */
export async function instanceState(instance: string): Promise<InstanceState> {
  try {
    const { state } = record(record(await call('GET', `/instance/connectionState/${instance}`, 'consultar a conexão')).instance);
    return state === 'open' || state === 'connecting' ? state : 'close';
  } catch (error) {
    if (error instanceof EvolutionError && error.status === 404) return 'close';
    throw error;
  }
}

/**
 * A Evolution original abre todas as conversas do número e as envia ao webhook.
 * Só conecta alguém na imagem do Nairim, que descarta as conversas alheias.
 */
async function assertOnlyReadsNotesToSelf(): Promise<void> {
  const { version } = record(await call('GET', '/', 'consultar a versão'));
  if (typeof version !== 'string' || !version.endsWith('-nairim')) throw new EvolutionError(null, 'conferir a imagem (use docker/evolution)');
}

export async function createInstance(instance: string): Promise<void> {
  await assertOnlyReadsNotesToSelf();
  await call('POST', '/instance/create', 'criar a instância', {
    instanceName: instance,
    integration: 'WHATSAPP-BAILEYS',
    qrcode: false,
    groupsIgnore: true,
    webhook: {
      enabled: true,
      url: `${env.WHATSAPP_WEBHOOK_BASE_URL}/api/whatsapp/webhook/${instance}`,
      headers: { authorization: `Bearer ${webhookToken(instance)}` },
      byEvents: false,
      base64: false,
      events: EVENTS,
    },
  });
}

/** QR Code atual (data URL), iniciando o pareamento se preciso. Nulo enquanto não há um. */
export async function readQrCode(instance: string): Promise<string | null> {
  const { base64 } = record(await call('GET', `/instance/connect/${instance}`, 'gerar o QR Code'));
  return typeof base64 === 'string' && base64.startsWith('data:image/') ? base64 : null;
}

export async function connectedPhone(instance: string): Promise<string | null> {
  const list = await call('GET', `/instance/fetchInstances?instanceName=${instance}`, 'consultar o número');
  const { ownerJid } = record(Array.isArray(list) ? list[0] : null);
  return phoneFromJid(typeof ownerJid === 'string' ? ownerJid : null);
}

/** Desconecta o aparelho e apaga a instância. Já apagada = sucesso. */
export async function deleteInstance(instance: string): Promise<void> {
  try {
    await call('DELETE', `/instance/delete/${instance}`, 'desconectar');
  } catch (error) {
    if (!(error instanceof EvolutionError && error.status === 404)) throw error;
  }
}

// ─── Mensagens ───────────────────────────────────────────────────────────────

/** Sem prévia de link: ninguém além da pessoa abre o endereço. */
export async function sendText(instance: string, phone: string, text: string): Promise<void> {
  await call('POST', `/message/sendText/${instance}`, 'enviar a mensagem', { number: `${phone}@s.whatsapp.net`, text, linkPreview: false });
}
