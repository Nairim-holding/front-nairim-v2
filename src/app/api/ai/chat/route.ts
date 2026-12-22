/**
 * Pergunta ao assistente de IA, com resposta em streaming (SSE).
 *
 * O middleware não cobre `/api`: a autenticação é o `withTenant` daqui. Route
 * Handler não tem a checagem de origem das Server Actions, por isso o `Origin`
 * é conferido à mão. Erros antes do stream voltam como `{ error: ChatError }`.
 */
import { sendChatMessage, type SendChatMessageDeps } from '@/core/ai/use-cases/send-chat-message';
import type { ChatError, ChatStreamEvent } from '@/core/ai/types';
import type { DecodedSessionToken } from '@/core/cryptography/token-signer';
import { ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '@/core/errors/domain-errors';
import { withTenant } from '@/infra/auth/session';
import { isAiChatConfigured } from '@/infra/config/env';
import { runWithTenant } from '@/infra/database/tenant-context';
import { aiTenantKey, openChatTurn } from '@/infra/factories/ai-chat-factory';
import { aiChatRequestSchema, type AiChatRequest } from '@/shared/validators/ai-chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 8 * 1024;
const PING_MS = 15_000;

function reject(status: number, error: ChatError): Response {
  return Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

const invalid = (status = 400) =>
  reject(status, { code: 'INVALID', message: 'Requisição inválida.', retryable: false });
const notEnabled = () =>
  reject(404, { code: 'NOT_ENABLED', message: 'O assistente não está habilitado para esta empresa.', retryable: false });

/** Só aceita chamadas feitas pela própria aplicação (proteção contra CSRF). */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return !!origin && !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!isAiChatConfigured()) return notEnabled();
  if (!isSameOrigin(request)) {
    return reject(403, { code: 'FORBIDDEN', message: 'Origem não permitida.', retryable: false });
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) return invalid(415);

  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return invalid(413);
  let body: AiChatRequest;
  try {
    body = aiChatRequestSchema.parse(JSON.parse(raw));
  } catch {
    return invalid();
  }

  try {
    return await withTenant(async (session) => {
      const turn = await openChatTurn(session);
      if ('error' in turn) return reject(turn.status, turn.error);
      return stream(request, session, body, turn.deps, turn.release);
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return reject(401, { code: 'FORBIDDEN', message: error.message, retryable: false });
    }
    if (error instanceof NotFoundError || error instanceof ValidationError) {
      return reject(503, { code: 'NOT_ENABLED', message: 'Modelo indisponível. Confira a seleção em Configurações.', retryable: false });
    }
    if (error instanceof ForbiddenError) {
      return reject(403, { code: 'FORBIDDEN', message: error.message, retryable: false });
    }
    console.error('[ai-chat] erro antes do stream', { error: (error as Error)?.name, code: (error as { code?: string })?.code });
    return reject(500, { code: 'INTERNAL', message: 'Não foi possível responder. Nenhum dado foi alterado.', retryable: true });
  }
}

function stream(
  request: Request,
  session: DecodedSessionToken,
  body: AiChatRequest,
  deps: SendChatMessageDeps,
  release: () => void,
): Response {
  const abort = new AbortController();
  request.signal.addEventListener('abort', () => abort.abort(), { once: true });
  const encoder = new TextEncoder();

  const events = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const write = (chunk: string) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          open = false; // o navegador já foi embora
        }
      };
      const send = (event: ChatStreamEvent) => write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      const ping = setInterval(() => write(': ping\n\n'), PING_MS);

      const run = async () => {
        try {
          // O contexto de tenant não atravessa o stream: é aberto de novo aqui.
          await runWithTenant(session.company_id, async () => {
            await sendChatMessage({
              conversationId: body.conversationId ?? null,
              text: body.message,
              clientMessageId: body.clientMessageId,
              userKey: aiTenantKey(session.company_id),
              signal: abort.signal,
            }, deps, send);
          });
        } catch (error) {
          deps.onError?.(error);
          send({ type: 'error', code: 'INTERNAL', message: 'Não foi possível responder. Nenhum dado foi alterado.', retryable: true });
        } finally {
          clearInterval(ping);
          release();
          if (open) {
            open = false;
            try { controller.close(); } catch { /* já fechado */ }
          }
        }
      };
      void run();
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(events, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      // no-transform impede a compressão de segurar o stream.
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
