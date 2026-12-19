/**
 * Tipos do Assistente de Dados (chat com IA): blocos exibidos na tela, fontes e
 * o protocolo SSE entre `POST /api/ai/chat` e a interface.
 *
 * Camada: core (só tipos — importável por Client Components).
 */

export type AnswerKind = 'ANSWER' | 'NOT_FOUND' | 'FORBIDDEN' | 'REFUSAL' | 'ERROR' | 'ABORTED';
export type GroundingStatus = 'VERIFIED' | 'UNVERIFIED' | 'NOT_APPLICABLE';
export type ColumnFormat = 'text' | 'currency' | 'date' | 'percent' | 'number' | 'link';

export interface DataColumn {
  key: string;
  label: string;
  format: ColumnFormat;
}

export interface DataRow {
  id: string;
  /** Rota interna do Nairim (`/dashboard/...`). */
  href?: string;
  cells: Record<string, string | number | null>;
}

/** De onde veio a informação — montado no servidor, nunca pelo modelo. */
export interface SourceRef {
  module: string;
  label: string;
  href?: string;
}

/**
 * Papel da cor no gráfico; a cor de verdade vem do tema na tela.
 * `muted` = referência discreta (planejado, período base);
 * `series` = paleta do tema, na ordem dos itens.
 */
export type ChartTone = 'income' | 'expense' | 'alert' | 'muted' | 'neutral' | 'series';

export interface ChartSeries {
  name: string;
  tone: ChartTone;
  values: number[];
  /** Cor de cada barra, quando difere da série (ex.: gasto acima do planejado). */
  tones?: (ChartTone | null)[];
  /** Texto curto ao lado do valor de cada barra (ex.: "251%"). */
  notes?: (string | null)[];
}

/** Gráfico montado no servidor com os mesmos números da tabela. */
export type ChartSpec =
  | {
      type: 'bar';
      /** horizontal = ranking (nomes longos); vertical = sequência de meses ou poucos itens. */
      orientation: 'horizontal' | 'vertical';
      format: ColumnFormat;
      categories: string[];
      series: ChartSeries[];
    }
  | {
      type: 'donut';
      format: ColumnFormat;
      slices: { name: string; value: number; tone: ChartTone }[];
      /** Destaque no centro (ex.: total gasto, taxa de vacância). */
      center?: { value: number; label: string; format: ColumnFormat };
    }
  | {
      type: 'gauge';
      /** Percentual usado; pode passar de 100. */
      percent: number;
      label: string;
      detail: string;
      tone: ChartTone;
    };

/** Dado exibido na tela com os valores do banco. Nunca passa pelo modelo. */
export type DataBlock =
  | {
      kind: 'table';
      id: string;
      title: string;
      columns: DataColumn[];
      rows: DataRow[];
      total: number;
      truncated: boolean;
      source: SourceRef;
    }
  | {
      kind: 'metrics';
      id: string;
      title: string;
      metrics: { label: string; value: number; format: ColumnFormat }[];
      source: SourceRef;
    }
  | {
      kind: 'chart';
      id: string;
      title: string;
      subtitle?: string;
      chart: ChartSpec;
      source: SourceRef;
    };

export type ChatErrorCode =
  | 'RATE_LIMITED'
  | 'QUOTA_EXCEEDED'
  | 'BUSY'
  | 'PROVIDER_UNAVAILABLE'
  | 'TIMEOUT'
  | 'FORBIDDEN'
  | 'NOT_ENABLED'
  | 'NOT_FOUND'
  | 'INVALID'
  | 'INTERNAL';

export interface ChatError {
  code: ChatErrorCode;
  message: string;
  retryable: boolean;
  /** ISO 8601: quando o limite libera. */
  resetAt?: string;
}

export type ChatPhase = 'waiting' | 'tool' | 'writing';

export type ChatStreamEvent =
  | { type: 'meta'; conversationId: string; messageId: string; maskedInput: string[] }
  | { type: 'status'; phase: ChatPhase; toolLabel?: string }
  | { type: 'data'; block: DataBlock }
  | { type: 'delta'; text: string }
  | {
      type: 'final';
      answerKind: AnswerKind;
      sources: SourceRef[];
      grounding: GroundingStatus;
      /** Texto completo já com nomes — substitui o que foi transmitido. */
      text: string;
    }
  | ({ type: 'error' } & ChatError);

/** Conversa anterior na lista do histórico. */
export interface ConversationSummary {
  id: string;
  title: string;
  /** ISO 8601. */
  lastMessageAt: string;
}

/** Mensagem de uma conversa reaberta: o que foi mostrado na tela, com nomes reais. */
export interface HistoryMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  blocks: DataBlock[];
  sources: SourceRef[];
  answerKind?: AnswerKind;
  grounding?: GroundingStatus;
  /** Liga a pergunta à resposta. */
  clientMessageId: string;
}

export const AI_CHAT_MAX_INPUT = 2000;
