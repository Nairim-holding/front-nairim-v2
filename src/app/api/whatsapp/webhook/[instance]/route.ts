/**
 * Webhook da Evolution API: uma URL por instância, com um segredo próprio no
 * `Authorization`. Responde na hora e trabalha depois: resposta demorada ou
 * diferente de 2xx faz a Evolution enviar tudo de novo.
 */
import { after } from 'next/server';
import { parseConnectionChange, parseIncomingMessage } from '@/core/whatsapp/incoming';
import { isWhatsappAgentConfigured } from '@/infra/config/env';
import { runWithTenant } from '@/infra/database/tenant-context';
import { findConnectionByInstance, setConnected } from '@/infra/repositories/prisma-whatsapp-repository';
import { isWebhookAuthorized } from '@/infra/whatsapp/evolution-client';
import { receiveWhatsappMessage, registerConnection } from '@/server/services/whatsapp-agent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const status = (code: number) => new Response(null, { status: code, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request, { params }: { params: Promise<{ instance: string }> }): Promise<Response> {
  if (!isWhatsappAgentConfigured()) return status(404);
  const { instance } = await params;
  if (!isWebhookAuthorized(instance, request.headers.get('authorization'))) return status(401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return status(400);
  }

  const agent = await findConnectionByInstance(instance);
  // Instância antiga, de um pareamento já substituído.
  if (!agent) return status(404);

  const change = parseConnectionChange(body);
  if (change) {
    if (!change.connected) await runWithTenant(agent.company_id, () => setConnected(agent, false));
    else if (change.phone) {
      const { phone } = change;
      after(() => registerConnection(agent, phone));
    }
    return status(204);
  }
  const message = parseIncomingMessage(body);
  if (message) after(() => receiveWhatsappMessage(agent, message));
  return status(204);
}
