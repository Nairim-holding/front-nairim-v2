'use client';

/**
 * Conversa com o assistente: envia a pergunta a `/api/ai/chat`, lê o SSE e
 * mantém as mensagens da tela. O texto que chega é aplicado em lotes (um por
 * quadro) para não redesenhar a cada token.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AnswerKind, ChatError, ChatPhase, ChatStreamEvent, DataBlock, GroundingStatus, HistoryMessage, SourceRef,
} from '@/core/ai/types';

export interface ChatMessageView {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  blocks: DataBlock[];
  sources: SourceRef[];
  status: 'streaming' | 'done' | 'error' | 'aborted';
  phase?: ChatPhase;
  toolLabel?: string;
  answerKind?: AnswerKind;
  grounding?: GroundingStatus;
  error?: ChatError;
  /** Na pergunta: dados pessoais removidos antes do envio. */
  maskedInput?: string[];
  /** Liga a pergunta à resposta e evita duplicar no "Tentar de novo". */
  clientMessageId: string;
}

const CONNECTION_ERROR: ChatError = {
  code: 'PROVIDER_UNAVAILABLE',
  message: 'A conexão foi interrompida. Nenhum dado foi alterado.',
  retryable: true,
};

/** Limites que travam o campo: a faixa acima dele já explica o motivo. */
export const blocksInput = (error: ChatError) => (
  error.code === 'QUOTA_EXCEEDED' || (error.code === 'RATE_LIMITED' && !!error.resetAt)
);

const newId = () => globalThis.crypto?.randomUUID?.()
  ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function useChatStream() {
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [limit, setLimit] = useState<ChatError | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const conversationId = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  // Libera o campo quando o limite vence.
  useEffect(() => {
    if (!limit?.resetAt) return;
    const wait = Math.min(Math.max(new Date(limit.resetAt).getTime() - Date.now(), 0), 2 ** 31 - 1);
    const timer = setTimeout(() => setLimit(null), wait);
    return () => clearTimeout(timer);
  }, [limit]);

  const run = useCallback(async (question: string, clientMessageId: string) => {
    const controller = new AbortController();
    abort.current = controller;
    setStreaming(true);

    const patch = (role: ChatMessageView['role'], change: (message: ChatMessageView) => Partial<ChatMessageView>) => {
      setMessages((current) => current.map((message) => (
        message.role === role && message.clientMessageId === clientMessageId
          ? { ...message, ...change(message) }
          : message
      )));
    };

    let pending = '';
    let frame = 0;
    const flush = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!pending) return;
      const text = pending;
      pending = '';
      patch('assistant', (message) => ({ text: message.text + text }));
    };

    let settled = false;
    const fail = (error: ChatError) => {
      settled = true;
      flush();
      patch('assistant', () => ({ status: 'error', error }));
      if (blocksInput(error)) setLimit(error);
    };

    const apply = (event: ChatStreamEvent) => {
      switch (event.type) {
        case 'meta':
          conversationId.current = event.conversationId;
          setActiveId(event.conversationId);
          if (event.maskedInput.length) patch('user', () => ({ maskedInput: event.maskedInput }));
          break;
        case 'status':
          patch('assistant', () => ({ phase: event.phase, toolLabel: event.toolLabel }));
          break;
        case 'data':
          patch('assistant', (message) => ({ blocks: [...message.blocks, event.block] }));
          break;
        case 'delta':
          pending += event.text;
          frame ||= requestAnimationFrame(flush);
          break;
        case 'final':
          settled = true;
          pending = '';
          cancelAnimationFrame(frame);
          patch('assistant', () => ({
            status: 'done', text: event.text, answerKind: event.answerKind,
            sources: event.sources, grounding: event.grounding,
          }));
          break;
        case 'error':
          fail(event);
          break;
      }
    };

    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: conversationId.current, message: question, clientMessageId }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null) as { error?: ChatError } | null;
        fail(body?.error ?? CONNECTION_ERROR);
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const chunk of frames) {
          const data = chunk.split('\n').find((line) => line.startsWith('data: '));
          if (data) apply(JSON.parse(data.slice(6)) as ChatStreamEvent);
        }
      }
      if (!settled) fail(CONNECTION_ERROR);
    } catch {
      if (controller.signal.aborted) {
        flush();
        patch('assistant', () => ({ status: 'aborted' }));
      } else if (!settled) {
        fail(CONNECTION_ERROR);
      }
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setStreaming(false);
      }
    }
  }, []);

  const placeholder = (role: ChatMessageView['role'], text: string, clientMessageId: string): ChatMessageView => ({
    id: `${role}-${clientMessageId}`,
    role,
    text,
    blocks: [],
    sources: [],
    status: role === 'user' ? 'done' : 'streaming',
    clientMessageId,
  });

  const send = useCallback((question: string) => {
    const text = question.trim();
    if (!text || abort.current) return;
    const clientMessageId = newId();
    setMessages((current) => [
      ...current,
      placeholder('user', text, clientMessageId),
      placeholder('assistant', '', clientMessageId),
    ]);
    void run(text, clientMessageId);
  }, [run]);

  const retry = useCallback((clientMessageId: string) => {
    if (abort.current) return;
    const question = messages.find((message) => message.role === 'user' && message.clientMessageId === clientMessageId)?.text;
    if (!question) return;
    setMessages((current) => current.map((message) => (
      message.role === 'assistant' && message.clientMessageId === clientMessageId
        ? placeholder('assistant', '', clientMessageId)
        : message
    )));
    void run(question, clientMessageId);
  }, [messages, run]);

  const stop = useCallback(() => abort.current?.abort(), []);

  const reset = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    conversationId.current = null;
    setActiveId(null);
    setStreaming(false);
    setMessages([]);
  }, []);

  /** Reabre uma conversa anterior; a próxima pergunta continua nela. */
  const open = useCallback((id: string, history: HistoryMessage[]) => {
    abort.current?.abort();
    abort.current = null;
    conversationId.current = id;
    setActiveId(id);
    setStreaming(false);
    setMessages(history.map((message): ChatMessageView => {
      if (message.role === 'user') {
        return { id: message.id, role: 'user', text: message.text, blocks: [], sources: [], status: 'done', clientMessageId: message.clientMessageId };
      }
      const failed = message.answerKind === 'ERROR';
      return {
        id: message.id,
        role: 'assistant',
        text: message.text,
        blocks: message.blocks,
        sources: message.sources,
        status: failed ? 'error' : message.answerKind === 'ABORTED' ? 'aborted' : 'done',
        answerKind: message.answerKind,
        grounding: message.grounding,
        error: failed ? { code: 'INTERNAL', message: 'Esta resposta não foi concluída.', retryable: false } : undefined,
        clientMessageId: message.clientMessageId,
      };
    }));
  }, []);

  return { messages, streaming, limit, setLimit, activeId, send, retry, stop, reset, open };
}
