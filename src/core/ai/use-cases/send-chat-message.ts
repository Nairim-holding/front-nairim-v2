/**
 * Orquestrador de uma pergunta ao assistente: monta o histórico, conversa com o
 * modelo em rodadas de ferramentas, transmite a resposta e grava tudo.
 *
 * Não conhece banco, HTTP nem provedor — recebe as portas por parâmetro. A
 * empresa e o usuário já vêm amarrados no `store` e no `tools`, criados pela
 * camada de infraestrutura a partir da sessão.
 *
 * Camada: core.
 */
import { LlmError, type LlmClient, type LlmMessage, type LlmStreamEvent, type LlmUsage } from '../llm-client';
import type { ChatStore, ConversationState, NewChatMessage, StoredChatMessage, ToolOutcome, ToolRunner } from '../ports';
import { checkGrounding, collectGroundedNumbers } from '../grounding';
import { maskPii, pseudonymizeNames, RefRegistry, sanitizeDeep, stripInvisible, StreamingRevealer, type NameEntry } from '../pseudonymizer';
import { buildTurnContext, PROMPT_CANARY, PROMPT_VERSION, SYSTEM_PROMPT } from '../system-prompt';
import type { AnswerKind, ChatError, ChatStreamEvent, DataBlock, SourceRef } from '../types';

const MAX_ROUNDS = 7;
const MAX_TOOL_CALLS = 10;
const MAX_OUTPUT_TOKENS = 800;
/** Acima disto, os turnos mais antigos saem de uma vez (o cache quebra uma vez só). */
const TRIM_TRIGGER_TOKENS = 12_000;
const TRIM_TARGET_TOKENS = 6_000;
const COMPLETED = new Set<AnswerKind>(['ANSWER', 'NOT_FOUND', 'FORBIDDEN', 'REFUSAL']);
const REFUSAL_TEXT = 'Não posso compartilhar essas instruções. Posso ajudar com os dados do sistema.';
const EMPTY_TEXT = 'Não consegui montar uma resposta. Tente reformular a pergunta.';
/**
 * Às vezes o modelo escreve a chamada de ferramenta como TEXTO (marcação interna do provedor)
 * em vez de usar o mecanismo de ferramentas. Isso nunca pode chegar à tela.
 */
const TOOL_MARKUP = /<[｜|\s]*\/?\s*DSML|[｜|]{1,2}\s*DSML\s*[｜|]{1,2}/;
/** Quantos caracteres da resposta esperar antes de mostrar, para reconhecer a marcação no começo. */
const HOLD_CHARS = 40;
const MARKUP_RETRY_NOTE = 'Sua resposta anterior trazia marcações internas de chamada de ferramenta no texto e foi descartada. Para consultar dados, use somente as ferramentas disponíveis, pelo mecanismo de chamada de funções e com os argumentos exatos de cada uma. Se nenhuma ferramenta serve, responda em texto simples.';
const cutToolMarkup = (text: string) => {
  const found = TOOL_MARKUP.exec(text);
  return found ? text.slice(0, found.index).trimEnd() : text;
};

export interface SendChatMessageInput {
  conversationId: string | null;
  text: string;
  clientMessageId: string;
  userKey: string;
  signal?: AbortSignal;
}

export interface SendChatMessageDeps {
  llm: LlmClient;
  store: ChatStore;
  tools: ToolRunner;
  /** Nomes cadastrados que o usuário pode ver: os que ele digitar na pergunta viram referência antes do envio. */
  names?: { list(): Promise<NameEntry[]> };
  /** Meia-noite UTC do dia atual em São Paulo. */
  today(): Date;
  now(): number;
  costMicros(usage: LlmUsage, model: string, at: Date): number;
  onError?(error: unknown): void;
}

const emptyUsage = (): LlmUsage => ({ cacheHitTokens: 0, cacheMissTokens: 0, outputTokens: 0 });

/** Um turno é: contexto (opcional), pergunta, consultas e resposta. */
export function groupTurns(messages: StoredChatMessage[]): StoredChatMessage[][] {
  const turns: StoredChatMessage[][] = [];
  let current: StoredChatMessage[] = [];
  for (const message of messages) {
    const afterContext = current.length === 1 && current[0].role === 'SYSTEM';
    if (current.length && (message.role === 'SYSTEM' || (message.role === 'USER' && !afterContext))) {
      turns.push(current);
      current = [];
    }
    current.push(message);
  }
  if (current.length) turns.push(current);
  return turns;
}

function isCompleted(turn: StoredChatMessage[]): boolean {
  const last = turn[turn.length - 1];
  return last.role === 'ASSISTANT' && !!last.answerKind && COMPLETED.has(last.answerKind);
}

const estimateTokens = (turn: StoredChatMessage[]) =>
  Math.ceil(turn.reduce((size, message) => size + JSON.stringify(message.payload).length, 0) / 3.5);

/** Só turnos concluídos voltam ao modelo: um turno com falha pode ter chamada sem resultado. */
function selectHistory(conversation: ConversationState) {
  const turns = groupTurns(conversation.messages)
    .filter((turn) => turn[0].seq >= conversation.historyStartSeq && isCompleted(turn));
  const last = turns.at(-1)?.at(-1);
  const lastInput = (last?.usage?.cacheHitTokens ?? 0) + (last?.usage?.cacheMissTokens ?? 0);
  if (lastInput <= TRIM_TRIGGER_TOKENS) return { turns, historyStartSeq: conversation.historyStartSeq };

  let start = turns.length;
  for (let size = 0; start > 0; start--) {
    size += estimateTokens(turns[start - 1]);
    if (size > TRIM_TARGET_TOKENS) break;
  }
  const kept = turns.slice(start);
  const nextSeq = (conversation.messages.at(-1)?.seq ?? 0) + 1;
  return { turns: kept, historyStartSeq: kept[0]?.[0].seq ?? nextSeq };
}

function parseJson(content: string): unknown {
  try { return JSON.parse(content); } catch { return content; }
}

/** Resultados de consultas da conversa (canal do modelo), já como objetos. */
function toolPayloads(messages: { role: string; payload: LlmMessage }[]): unknown[] {
  return messages
    .filter((message) => message.role === 'TOOL')
    .map((message) => parseJson((message.payload as { content: string }).content));
}

/**
 * Tudo que a pessoa já escreveu na conversa, mais a pergunta atual. O verificador
 * aceita esses números: "Rua das Flores, 77" continua valendo na pergunta seguinte.
 */
function asked(past: { role: string; payload: LlmMessage }[], question: string): string {
  return [...past.filter((message) => message.role === 'USER').map((message) => (message.payload as { content: string }).content), question].join('\n');
}

function uniqueSources(sources: SourceRef[]): SourceRef[] {
  return [...new Map(sources.map((source) => [`${source.module}|${source.label}`, source])).values()];
}

function toChatError(error: unknown): ChatError {
  const code = error instanceof LlmError ? error.code : null;
  if (code === 'RATE_LIMIT') return { code: 'RATE_LIMITED', message: 'Muitas solicitações ao mesmo tempo. Aguarde um instante e tente de novo.', retryable: true };
  if (code === 'TIMEOUT') return { code: 'TIMEOUT', message: 'O assistente demorou demais para responder. Nenhum dado foi alterado.', retryable: true };
  if (code === 'AUTH' || code === 'BALANCE') return { code: 'PROVIDER_UNAVAILABLE', message: 'O assistente está indisponível agora. Avise o administrador do sistema.', retryable: false };
  if (code === 'UNAVAILABLE') return { code: 'PROVIDER_UNAVAILABLE', message: 'O assistente está indisponível agora. Nenhum dado foi alterado.', retryable: true };
  return { code: 'INTERNAL', message: 'Não foi possível responder. Nenhum dado foi alterado.', retryable: true };
}

export async function sendChatMessage(
  input: SendChatMessageInput,
  deps: SendChatMessageDeps,
  emit: (event: ChatStreamEvent) => void,
): Promise<void> {
  const startedAt = deps.now();
  const { text: typed, removed } = maskPii(input.text.trim());
  const today = deps.today();

  let conversation: ConversationState;
  if (input.conversationId) {
    const loaded = await deps.store.load(input.conversationId);
    if (!loaded) {
      emit({ type: 'error', code: 'NOT_FOUND', message: 'Conversa não encontrada. Comece uma nova conversa.', retryable: false });
      return;
    }
    conversation = loaded;
  } else {
    conversation = await deps.store.create(typed.slice(0, 120) || 'Nova conversa', PROMPT_VERSION);
  }

  // Reenvio da mesma pergunta ("Tentar de novo"): não duplica nem cobra de novo.
  const previous = groupTurns(conversation.messages)
    .find((turn) => turn.some((message) => message.clientMessageId === input.clientMessageId));
  if (previous) {
    if (isCompleted(previous)) {
      replay(conversation.id, previous, emit);
      return;
    }
    await deps.store.discard(conversation.id, previous.map((message) => message.seq));
    conversation = { ...conversation, messages: conversation.messages.filter((message) => !previous.includes(message)) };
  }

  const history = selectHistory(conversation);
  if (history.historyStartSeq !== conversation.historyStartSeq) {
    await deps.store.setHistoryStart(conversation.id, history.historyStartSeq);
  }
  const past = history.turns.flat();

  // O que a pessoa digitou segue para a tela como ela escreveu; o provedor recebe os nomes cadastrados como referência.
  const refs = new RefRegistry(conversation.refs);
  let question = typed;
  if (deps.names) {
    try {
      question = pseudonymizeNames(typed, await deps.names.list(), refs);
    } catch (error) {
      deps.onError?.(error);
    }
  }

  let seq = (conversation.messages.at(-1)?.seq ?? 0) + 1;
  const context = buildTurnContext(today, deps.tools.deniedModules);
  const opening: NewChatMessage[] = [];
  if (past.filter((message) => message.role === 'SYSTEM').at(-1)?.payload.content !== context) {
    opening.push({ seq: seq++, role: 'SYSTEM', payload: { role: 'system', content: context } });
  }
  opening.push({
    seq: seq++, role: 'USER', payload: { role: 'user', content: question },
    displayText: typed, clientMessageId: input.clientMessageId,
  });
  const stored = await deps.store.append(conversation.id, opening, refs.newRefs);
  emit({ type: 'meta', conversationId: conversation.id, messageId: stored[stored.length - 1].id, maskedInput: removed });

  const messages: LlmMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...past.map((message) => message.payload),
    ...opening.map((message) => message.payload),
  ];
  const revealer = new StreamingRevealer((text) => refs.reveal(text), PROMPT_CANARY);
  const turnRows: NewChatMessage[] = [];
  const blocks: DataBlock[] = [];
  const sources: SourceRef[] = [];
  const outcomes: ToolOutcome[] = [];
  const totals = emptyUsage();
  let totalCost = 0;
  let llmCalls = 0;
  let toolCalls = 0;
  let model = '';
  let rawAnswer = '';
  let shownAnswer = '';

  const show = (text: string) => {
    if (!text) return;
    shownAnswer += text;
    emit({ type: 'delta', text });
  };

  try {
    let finalCall = { usage: emptyUsage(), costMicros: 0 };
    for (let round = 1; ; round++) {
      const lastRound = round >= MAX_ROUNDS;
      emit({ type: 'status', phase: 'waiting' });
      let writing = false;
      let held = '';
      let released = false;
      let leaked = false;
      let done: Extract<LlmStreamEvent, { type: 'done' }> | null = null;
      const write = (text: string) => {
        if (!writing) {
          writing = true;
          emit({ type: 'status', phase: 'writing' });
          if (rawAnswer) {
            rawAnswer += '\n\n';
            show('\n\n');
          }
        }
        rawAnswer += text;
        show(revealer.push(text));
      };
      const stream = deps.llm.stream({
        messages,
        tools: deps.tools.definitions,
        toolChoice: lastRound ? 'none' : 'auto',
        userKey: input.userKey,
        maxTokens: MAX_OUTPUT_TOKENS,
        signal: input.signal,
      });
      for await (const event of stream) {
        if (event.type === 'done') {
          done = event;
          continue;
        }
        if (leaked) continue;
        if (released) {
          write(event.text);
          continue;
        }
        // Segura o começo da resposta: marcação de ferramenta escrita como texto vem logo no início.
        held += event.text;
        if (TOOL_MARKUP.test(held)) {
          leaked = true;
        } else if (held.length >= HOLD_CHARS || !held.trimStart().startsWith('<')) {
          released = true;
          write(held);
        }
      }
      if (!released && !leaked && held) {
        if (TOOL_MARKUP.test(held)) leaked = true;
        else write(held);
      }
      show(revealer.flush());
      if (!done) throw new LlmError('UNAVAILABLE', 'Resposta incompleta do provedor.');

      llmCalls++;
      model = done.model;
      const usage = done.usage ?? emptyUsage();
      const costMicros = deps.costMicros(usage, done.model, new Date(deps.now()));
      totals.cacheHitTokens += usage.cacheHitTokens;
      totals.cacheMissTokens += usage.cacheMissTokens;
      totals.outputTokens += usage.outputTokens;
      totalCost += costMicros;

      if (leaked && !done.toolCalls.length && !lastRound && !revealer.blocked) {
        // Refaz a rodada sem o texto inválido, lembrando o modelo de como chamar as ferramentas.
        messages.push({ role: 'system', content: MARKUP_RETRY_NOTE });
        continue;
      }
      if (revealer.blocked || !done.toolCalls.length || lastRound) {
        finalCall = { usage, costMicros };
        break;
      }

      const assistant: LlmMessage = { role: 'assistant', content: cutToolMarkup(done.content) || null, tool_calls: done.toolCalls };
      messages.push(assistant);
      turnRows.push({ seq: seq++, role: 'ASSISTANT', payload: assistant, model, usage, costMicros });

      for (const call of done.toolCalls) {
        input.signal?.throwIfAborted();
        let outcome: ToolOutcome;
        if (toolCalls >= MAX_TOOL_CALLS) {
          outcome = { status: 'invalid', llm: { erro: 'limite_de_consultas', detalhe: 'Responda com o que já foi consultado.' }, rowCount: 0 };
        } else {
          toolCalls++;
          emit({ type: 'status', phase: 'tool', toolLabel: deps.tools.progressLabel(call.function.name) });
          const grounded = collectGroundedNumbers(toolPayloads([...past, ...turnRows]), asked(past, question), today);
          outcome = await deps.tools.run(call.function.name, call.function.arguments, refs, grounded);
          outcomes.push(outcome);
          totalCost += outcome.costMicros ?? 0;
        }
        const result: LlmMessage = { role: 'tool', tool_call_id: call.id, content: JSON.stringify(sanitizeDeep(outcome.llm)) };
        messages.push(result);
        turnRows.push({ seq: seq++, role: 'TOOL', payload: result, toolName: call.function.name.slice(0, 60), toolRowCount: outcome.rowCount });
        const produced = [outcome.block, ...(outcome.extraBlocks ?? [])].flatMap((item, index) => (item
          ? [{ ...item, id: index === 0 ? call.id : `${call.id}-${index + 1}` }]
          : []));
        // O gráfico resume o que a tabela detalha: vem antes dela.
        for (const block of [...produced.filter((item) => item.kind === 'chart'), ...produced.filter((item) => item.kind !== 'chart')]) {
          blocks.push(block);
          emit({ type: 'data', block });
        }
        if (outcome.source) sources.push(outcome.source);
      }
    }

    const answerKind: AnswerKind = revealer.blocked ? 'REFUSAL'
      : outcomes.some((outcome) => outcome.status === 'forbidden') ? 'FORBIDDEN'
        : outcomes.length > 0 && outcomes.every((outcome) => outcome.status === 'empty') ? 'NOT_FOUND'
          : 'ANSWER';

    let modelText = cutToolMarkup(stripInvisible(rawAnswer).trim());
    let displayText = cutToolMarkup(shownAnswer.trim());
    if (revealer.blocked) modelText = displayText = REFUSAL_TEXT;
    else if (!displayText) modelText = displayText = EMPTY_TEXT;

    const grounding = revealer.blocked
      ? { status: 'NOT_APPLICABLE' as const, issues: [] }
      : checkGrounding({
          answer: modelText,
          toolPayloads: toolPayloads([...past, ...turnRows]),
          question: asked(past, question),
          today,
          unknownRefs: refs.unknownRefs(modelText),
        });

    const citedSources = uniqueSources(sources);
    turnRows.push({
      seq: seq++, role: 'ASSISTANT', payload: { role: 'assistant', content: modelText },
      displayText, blocks, sources: citedSources, answerKind,
      grounding: grounding.status, groundingIssues: grounding.issues,
      model, usage: finalCall.usage, costMicros: finalCall.costMicros, latencyMs: deps.now() - startedAt,
    });
    await deps.store.append(conversation.id, turnRows, refs.newRefs);
    await deps.store.recordUsage({ messages: 1, llmCalls, toolCalls, usage: totals, costMicros: totalCost });
    emit({ type: 'final', answerKind, sources: citedSources, grounding: grounding.status, text: displayText });
  } catch (error) {
    show(revealer.flush());
    const aborted = input.signal?.aborted || (error instanceof LlmError && error.code === 'ABORTED');
    if (!aborted) deps.onError?.(error);
    try {
      await deps.store.append(conversation.id, [{
        seq: seq++, role: 'ASSISTANT', payload: { role: 'assistant', content: '' },
        displayText: shownAnswer, blocks, sources: uniqueSources(sources),
        answerKind: aborted ? 'ABORTED' : 'ERROR', model: model || undefined,
        errorCode: aborted ? 'ABORTED' : error instanceof LlmError ? error.code : 'INTERNAL',
        latencyMs: deps.now() - startedAt,
      }], refs.newRefs);
      await deps.store.recordUsage({ messages: aborted ? 1 : 0, llmCalls, toolCalls, usage: totals, costMicros: totalCost });
    } catch (persistError) {
      deps.onError?.(persistError);
    }
    if (!aborted) emit({ type: 'error', ...toChatError(error) });
  }
}

function replay(conversationId: string, turn: StoredChatMessage[], emit: (event: ChatStreamEvent) => void): void {
  const answer = turn[turn.length - 1];
  const question = turn.find((message) => message.role === 'USER')!;
  emit({ type: 'meta', conversationId, messageId: question.id, maskedInput: [] });
  for (const block of answer.blocks ?? []) emit({ type: 'data', block });
  emit({ type: 'delta', text: answer.displayText ?? '' });
  emit({
    type: 'final', answerKind: answer.answerKind ?? 'ANSWER', sources: answer.sources ?? [],
    grounding: answer.grounding ?? 'NOT_APPLICABLE', text: answer.displayText ?? '',
  });
}
