/**
 * Portas usadas pelo orquestrador do chat: execução de ferramentas e
 * persistência da conversa. Implementações em `infra/`.
 *
 * Camada: core.
 */
import type { LlmMessage, LlmToolDefinition, LlmUsage } from './llm-client';
import type { EntityRef, RefRegistry } from './pseudonymizer';
import type { AnswerKind, DataBlock, GroundingStatus, SourceRef } from './types';

export interface ToolOutcome {
  status: 'ok' | 'empty' | 'forbidden' | 'invalid' | 'error';
  /** Canal do modelo: pseudonimizado e sem texto livre. */
  llm: Record<string, unknown>;
  /** Canal da tela: nomes reais e valores do banco. */
  block?: DataBlock;
  /** Outros blocos da mesma consulta (ex.: ficha do imóvel com IPTU e contratos). */
  extraBlocks?: DataBlock[];
  source?: SourceRef;
  rowCount: number;
  /** Custo da própria consulta (busca paga), em milionésimos de dólar. */
  costMicros?: number;
}

export interface WebResult {
  title: string;
  url: string;
  summary: string;
  /** Data de publicação (ISO), quando a busca informa. */
  date: string | null;
}

/** Busca na internet: recebe só o texto da consulta. */
export interface WebSearchClient {
  search(query: string): Promise<WebResult[]>;
}

export interface ToolRunner {
  /** Só as ferramentas que o usuário pode usar, em ordem fixa. */
  readonly definitions: LlmToolDefinition[];
  /** Rótulos dos módulos sem permissão (vão no contexto do turno). */
  readonly deniedModules: string[];
  /** Texto de progresso, ex.: "Consultando locações". */
  progressLabel(name: string): string;
  /**
   * @param grounded números (em centavos) que já apareceram na conversa; a
   *   ferramenta de cálculo só aceita valores que estejam aqui.
   */
  run(name: string, rawArguments: string, refs: RefRegistry, grounded?: ReadonlySet<number>): Promise<ToolOutcome>;
}

export type MessageRole = 'SYSTEM' | 'USER' | 'ASSISTANT' | 'TOOL';

export interface NewChatMessage {
  seq: number;
  role: MessageRole;
  payload: LlmMessage;
  clientMessageId?: string;
  displayText?: string;
  blocks?: DataBlock[];
  sources?: SourceRef[];
  toolName?: string;
  toolRowCount?: number;
  answerKind?: AnswerKind;
  grounding?: GroundingStatus;
  groundingIssues?: string[];
  model?: string;
  usage?: LlmUsage;
  costMicros?: number;
  latencyMs?: number;
  errorCode?: string;
}

export interface StoredChatMessage extends NewChatMessage {
  id: string;
}

export interface ConversationState {
  id: string;
  historyStartSeq: number;
  messages: StoredChatMessage[];
  refs: EntityRef[];
}

export interface UsageDelta {
  messages: number;
  llmCalls: number;
  toolCalls: number;
  usage: LlmUsage;
  costMicros: number;
}

/** Toda operação é escopada pela empresa E pelo usuário da sessão. */
export interface ChatStore {
  load(conversationId: string): Promise<ConversationState | null>;
  create(title: string, promptVersion: string): Promise<ConversationState>;
  append(conversationId: string, messages: NewChatMessage[], refs?: EntityRef[]): Promise<StoredChatMessage[]>;
  discard(conversationId: string, seqs: number[]): Promise<void>;
  setHistoryStart(conversationId: string, seq: number): Promise<void>;
  recordUsage(delta: UsageDelta): Promise<void>;
}
