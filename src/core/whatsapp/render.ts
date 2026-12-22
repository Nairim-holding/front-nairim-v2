/**
 * Resposta do assistente em texto de WhatsApp: a mesma informação da tela
 * (nomes e valores reais), sem tabela nem gráfico.
 *
 * Camada: core (funções puras).
 */
import { formatValue } from '@/core/ai/format';
import type { AnswerKind, DataBlock, GroundingStatus, SourceRef } from '@/core/ai/types';

const MAX_ROWS = 20;
/** O WhatsApp aceita bem mais; acima disso a leitura fica ruim no celular. */
const MAX_CHARS = 3500;
const MAX_MESSAGES = 4;

export interface Answer {
  text: string;
  blocks: DataBlock[];
  sources: SourceRef[];
  answerKind: AnswerKind;
  grounding: GroundingStatus;
  /** Dados removidos da pergunta antes do envio à IA (ex.: "CPF"). */
  maskedInput: string[];
}

/** Texto vindo do modelo: negrito do WhatsApp e nenhum endereço externo com parâmetros. */
export function toWhatsappText(text: string): string {
  return text
    .replace(/!?\[([^\]\n]*)\]\([^)\s]*\)/g, '$1')
    .replace(/https?:\/\/([^\s/?#)]+)[^\s)]*/gi, '$1')
    .replace(/^\s*#{1,6}\s+(.+)$/gm, '*$1*')
    .replace(/\*\*([^*\n]+)\*\*/g, '*$1*')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Um asterisco dentro do valor quebraria o negrito da linha. */
const plain = (value: string) => value.replace(/\s+/g, ' ').replace(/\*/g, '').trim();

function renderBlock(block: DataBlock): string[] {
  const title = `*${plain(block.title)}*`;
  if (block.kind === 'metrics') {
    return [title, ...block.metrics.map((metric) => `• ${plain(metric.label)}: *${formatValue(metric.value, metric.format)}*`)];
  }
  if (block.kind === 'table') {
    const [first, ...rest] = block.columns;
    const lines = block.rows.slice(0, MAX_ROWS).map((row) => {
      const details = rest
        .filter((column) => row.cells[column.key] !== null && row.cells[column.key] !== undefined && row.cells[column.key] !== '')
        .map((column) => {
          const value = plain(formatValue(row.cells[column.key], column.format));
          return rest.length === 1 ? value : `${plain(column.label)}: ${value}`;
        });
      const name = `*${plain(formatValue(row.cells[first.key] ?? null, first.format))}*`;
      return details.length ? `• ${name} — ${details.join(' · ')}` : `• ${name}`;
    });
    const left = Math.max(block.total, block.rows.length) - lines.length;
    if (left > 0) lines.push(`_… e mais ${left.toLocaleString('pt-BR')}. Veja a lista completa no Nairim._`);
    return [title, ...lines];
  }
  const { chart } = block;
  if (chart.type === 'gauge') return [title, `${plain(chart.label)}: ${formatValue(chart.percent, 'percent')} (${plain(chart.detail)})`];
  if (chart.type === 'donut') return [title, ...chart.slices.map((slice) => `• ${plain(slice.name)}: ${formatValue(slice.value, chart.format)}`)];
  return [title, ...chart.categories.slice(0, MAX_ROWS).map((category, index) => {
    const values = chart.series.map((series) => (chart.series.length > 1 ? `${plain(series.name)} ` : '') + formatValue(series.values[index] ?? null, chart.format));
    return `• *${plain(category)}* — ${values.join(' · ')}`;
  })];
}

/** Junta as linhas em mensagens curtas, sem partir uma linha no meio. */
function paginate(sections: string[][]): string[] {
  const messages: string[] = [];
  for (const lines of sections) {
    let current = '';
    for (const line of lines.map((item) => item.slice(0, MAX_CHARS))) {
      if (current && current.length + line.length + 1 > MAX_CHARS) {
        messages.push(current);
        current = '';
      }
      current += current ? `\n${line}` : line;
    }
    if (current) messages.push(current);
  }
  return messages;
}

/** @param siteUrl endereço público do Nairim (https), para o link da fonte. */
export function renderAnswer(answer: Answer, siteUrl: string | null): string[] {
  // O gráfico repete os números da tabela da mesma consulta.
  const detailed = answer.blocks.filter((block) => block.kind !== 'chart');
  const blocks = detailed.length ? detailed : answer.blocks;
  const notes: string[] = [];
  if (answer.grounding === 'UNVERIFIED') {
    notes.push(blocks.length
      ? '_Confira os valores na lista enviada em seguida._'
      : '_Não foi possível conferir os valores desta resposta._');
  }
  if (answer.maskedInput.length) notes.push(`_Removido antes do envio à IA: ${answer.maskedInput.join(', ')}._`);
  const sources = answer.sources.map((source) => `_Fonte: ${plain(source.module)} · ${plain(source.label)}_`
    + (siteUrl && source.href ? `\n${siteUrl}${source.href}` : ''));

  const main = [...toWhatsappText(answer.text).split('\n'), ...(notes.length || sources.length ? [''] : []), ...notes, ...sources];
  const messages = paginate([main, ...blocks.map(renderBlock)]);
  if (messages.length <= MAX_MESSAGES) return messages;
  return [...messages.slice(0, MAX_MESSAGES), '_A resposta é longa. Veja o restante no assistente de dados do Nairim._'];
}
