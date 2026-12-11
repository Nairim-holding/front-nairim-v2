/**
 * `calcular`: contas feitas em código sobre valores que JÁ vieram das consultas
 * da conversa. O modelo não faz contas; este é o caminho para somas, médias,
 * diferenças e percentuais que as consultas não entregaram prontos.
 *
 * Cada valor precisa ter aparecido nas consultas (ou na pergunta): assim a
 * ferramenta não vira um jeito de "confirmar" número inventado.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { calculate, CalcError, parseAmount, type Amount, type Operation } from '@/core/ai/calc';
import { groundedKey } from '@/core/ai/grounding';
import { defineTool, enumOf, found, parameters, STRING, ToolInputError } from './shared';

const OPERATIONS = ['soma', 'media', 'diferenca', 'percentual', 'dividir', 'multiplicar'] as const satisfies readonly Operation[];
const LABEL: Record<Operation, string> = {
  soma: 'soma',
  media: 'média',
  diferenca: 'diferença',
  percentual: 'percentual',
  dividir: 'divisão',
  multiplicar: 'multiplicação',
};
/** O 2º termo de uma divisão ou multiplicação pode ser uma quantidade pequena (ex.: 6 meses). */
const MAX_CONSTANT = 1000;
const MAX_INPUTS_SHOWN = 6;

export const calculatorTool = defineTool({
  name: 'calcular',
  description: 'Faz contas com valores que JÁ vieram das consultas desta conversa: soma, média, diferença, percentual (quanto um valor representa de outro), divisão e multiplicação. Use sempre que a pergunta pedir uma conta que a consulta não entregou pronta. Informe os valores exatamente como vieram (ex.: "R$ 199.016,46"). Em divisão e multiplicação, o 2º valor pode ser uma quantidade, como "6" (meses).',
  parameters: parameters({
    operacao: { ...enumOf(...OPERATIONS), description: 'diferenca = 1º − 2º; percentual = quanto o 1º representa do 2º; dividir = 1º ÷ 2º; multiplicar = 1º × 2º; soma e media aceitam de 2 a 24 valores' },
    valores: { type: 'array', items: STRING, minItems: 2, maxItems: 24, description: 'Valores como vieram das consultas, ex.: ["R$ 199.016,46", "6"]' },
  }),
  schema: z.object({
    operacao: z.enum(OPERATIONS),
    valores: z.array(z.string().trim().min(1).max(30)).min(2).max(24),
  }).strict(),
  resources: [],
  progress: 'Fazendo o cálculo',
  async execute(args, { grounded }) {
    const inputs: Amount[] = args.valores.map((text) => {
      const amount = parseAmount(text);
      if (!amount) {
        throw new ToolInputError(`Valor inválido: "${text}". Use o valor como veio da consulta, ex.: "R$ 1.234,56" ou "6".`);
      }
      return amount;
    });

    inputs.forEach((amount, index) => {
      const constant = (args.operacao === 'dividir' || args.operacao === 'multiplicar') && index === 1
        && amount.kind === 'number' && Number.isInteger(amount.value) && Math.abs(amount.value) <= MAX_CONSTANT;
      if (!constant && !grounded.has(groundedKey(amount.value))) {
        throw new ToolInputError(`O valor "${args.valores[index]}" não apareceu nas consultas desta conversa. Consulte-o primeiro; não calcule com valores que você não viu.`);
      }
    });

    let result;
    try {
      result = calculate(args.operacao, inputs);
    } catch (error) {
      if (error instanceof CalcError) throw new ToolInputError(error.message);
      throw error;
    }

    const label = LABEL[args.operacao];
    const source = { module: 'Cálculo', label: `Cálculo (${label}) com valores já consultados` };
    const shown = inputs.length <= MAX_INPUTS_SHOWN
      ? inputs.map((amount, index) => ({ label: `Valor ${index + 1}`, value: amount.value, format: amount.kind }))
      : [{ label: 'Valores somados', value: inputs.length, format: 'number' as const }];

    return found({
      source,
      total: 1,
      rowCount: 1,
      data: {
        operacao: label,
        conta: result.expression,
        resultado_formatado: result.formatted,
        resultado: result.value,
      },
      block: {
        kind: 'metrics',
        title: 'Cálculo',
        metrics: [...shown, { label: `Resultado (${label})`, value: result.value, format: result.kind }],
      },
    });
  },
});
