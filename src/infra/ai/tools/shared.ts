/**
 * Contrato e utilidades das ferramentas do assistente. Cada ferramenta é uma
 * consulta SOMENTE LEITURA, com argumentos validados e sem nenhum parâmetro de
 * empresa ou ID: a empresa vem do {@link ToolContext}, montado da sessão.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import type { ToolOutcome, WebSearchClient } from '@/core/ai/ports';
import type { RefEntityType, RefRegistry } from '@/core/ai/pseudonymizer';
import type { DataBlock, SourceRef } from '@/core/ai/types';
import type { Prisma } from '@/generated/prisma/client';
import type { ExtendedPrisma } from '@/infra/database/prisma';
import { isValidIsoDateString } from '@/shared/utils/date-utils';

export const MAX_ROWS = 50;
export const DEFAULT_ROWS = 20;
/** Teto de linhas lidas para somar; acima disso a ferramenta se recusa em vez de somar parte. */
export const MAX_SCAN_ROWS = 20_000;

export interface ToolContext {
  db: ExtendedPrisma;
  companyId: string;
  /** Meia-noite UTC do dia atual em São Paulo. */
  today: Date;
  refs: RefRegistry;
  /** Permissão `view` do usuário no recurso. */
  can(resource: string): boolean;
  /** Números (em centavos) já vistos na conversa: a ferramenta de cálculo só aceita estes. */
  grounded: ReadonlySet<number>;
  /** Busca na internet; só existe quando configurada. */
  web?: WebSearchClient;
}

/** Argumento inválido: a mensagem volta para o modelo corrigir. */
export class ToolInputError extends Error {}
/** Volume grande demais para uma resposta confiável. */
export class ToolLimitError extends Error {}

export type PreparedTool =
  | { ok: true; resource: string | null; execute(context: ToolContext): Promise<ToolOutcome> }
  | { ok: false; detail: string };

export interface ChatTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  /**
   * Recursos de MENU_RESOURCES que podem liberar a ferramenta. Vazio = não lê
   * dados de nenhum módulo (ex.: cálculo): vale para quem pode consultar algo.
   */
  resources: string[];
  progress: string;
  /** Só aparece quando há busca na internet configurada. */
  needsWeb?: boolean;
  prepare(raw: unknown): PreparedTool;
}

export function defineTool<Schema extends z.ZodType>(definition: {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  schema: Schema;
  resources: string[];
  /** Recurso exigido para estes argumentos (padrão: o primeiro da lista). */
  resourceFor?(args: z.output<Schema>): string;
  progress: string;
  needsWeb?: boolean;
  execute(args: z.output<Schema>, context: ToolContext): Promise<ToolOutcome>;
}): ChatTool {
  const { schema, execute, resourceFor, ...tool } = definition;
  return {
    ...tool,
    prepare(raw) {
      const parsed = schema.safeParse(raw);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return { ok: false, detail: `${issue.path.join('.') || 'argumentos'}: ${issue.message}` };
      }
      const args = parsed.data as z.output<Schema>;
      return {
        ok: true,
        resource: resourceFor?.(args) ?? tool.resources[0] ?? null,
        execute: (context) => execute(args, context),
      };
    },
  };
}

// ─── JSON Schema enviado ao modelo ───────────────────────────────────────────
// Todas as propriedades são obrigatórias (opcional = aceita null), no formato
// compatível com o modo estrito do provedor.

export const STRING = { type: 'string' };
export const INTEGER = { type: 'integer' };
export const BOOLEAN = { type: 'boolean' };
export const enumOf = (...values: string[]) => ({ type: 'string', enum: values });
export const nullable = (schema: object, description?: string) => ({
  anyOf: [schema, { type: 'null' }],
  ...(description ? { description } : {}),
});
export const parameters = (properties: Record<string, object>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

// ─── Validação ───────────────────────────────────────────────────────────────

export const dateArg = z.string().refine(isValidIsoDateString, 'Use uma data real no formato AAAA-MM-DD.');
export const refArg = z.string().max(20).nullish();
/** Limites acima do teto são reduzidos ao teto. */
export const limitArg = z.number().int().min(1).nullish()
  .transform((value) => Math.min(value ?? DEFAULT_ROWS, MAX_ROWS));

export function assertPeriod(from: string, to: string, maxMonths = 24): void {
  if (from > to) throw new ToolInputError('A data inicial é posterior à final.');
  const limit = new Date(`${from}T00:00:00.000Z`);
  limit.setUTCMonth(limit.getUTCMonth() + maxMonths);
  if (new Date(`${to}T00:00:00.000Z`) >= limit) throw new ToolInputError(`O período máximo é de ${maxMonths} meses.`);
}

export function assertScan(...lists: unknown[][]): void {
  if (lists.some((list) => list.length >= MAX_SCAN_ROWS)) throw new ToolLimitError();
}

/** Resolve uma referência desta conversa para o ID real. */
export function idFromRef(refs: RefRegistry, ref: string | null | undefined, type: RefEntityType): string | undefined {
  if (!ref) return undefined;
  const entry = refs.resolve(ref);
  if (!entry || entry.entityType !== type) {
    throw new ToolInputError(`Referência ${ref} desconhecida. Use buscar_cadastro para obtê-la.`);
  }
  return entry.entityId;
}

// ─── Resultado ───────────────────────────────────────────────────────────────

type BlockWithoutId = DataBlock extends infer Block ? Block extends DataBlock ? Omit<Block, 'id' | 'source'> : never : never;

const sourcePayload = (source: SourceRef) => ({ rotulo: source.label, modulo: source.module });

/** Bloco extra da mesma consulta; pode ter a própria fonte (ex.: contratos dentro da ficha do imóvel). */
export type ExtraBlock = BlockWithoutId & { source?: SourceRef };

export function found(input: {
  source: SourceRef;
  total: number;
  truncated?: boolean;
  data: Record<string, unknown>;
  block: ExtraBlock;
  extraBlocks?: ExtraBlock[];
  /** Gráficos montados com os mesmos números (`core/ai/charts`); `null` = sem gráfico. */
  charts?: (ExtraBlock | null)[];
  rowCount: number;
}): ToolOutcome {
  const charts = (input.charts ?? []).filter((chart): chart is ExtraBlock => chart !== null);
  if (charts.length) input = { ...input, extraBlocks: [...(input.extraBlocks ?? []), ...charts] };
  return {
    status: 'ok',
    llm: {
      fonte: sourcePayload(input.source),
      vazio: false,
      total: input.total,
      truncado: input.truncated ?? false,
      dados: input.data,
    },
    block: { ...input.block, id: '', source: input.block.source ?? input.source } as DataBlock,
    ...(input.extraBlocks?.length
      ? { extraBlocks: input.extraBlocks.map((block) => ({ ...block, id: '', source: block.source ?? input.source }) as DataBlock) }
      : {}),
    source: input.source,
    rowCount: input.rowCount,
  };
}

export function nothingFound(source: SourceRef, detail?: string): ToolOutcome {
  return {
    status: 'empty',
    llm: { fonte: sourcePayload(source), vazio: true, total: 0, ...(detail ? { detalhe: detail } : {}) },
    source,
    rowCount: 0,
  };
}

// ─── Plano de contas ─────────────────────────────────────────────────────────

/** Minúsculas e sem acento, para comparar "Acácias" com "acacias". */
export const normalizeText = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const normalize = normalizeText;

const MAX_NAMES = 80;

/** O nome pedido não existe: devolve os cadastrados, para o modelo achar o equivalente ("luz" = energia elétrica). */
export async function unknownCategory(db: ExtendedPrisma, companyId: string): Promise<string> {
  const query = { where: { company_id: companyId, deleted_at: null }, select: { name: true }, orderBy: { name: 'asc' as const } };
  const [categories, subcategories] = await Promise.all([db.category.findMany(query), db.subcategory.findMany(query)]);
  const names = [...new Set([...categories, ...subcategories].map((row) => row.name))].slice(0, MAX_NAMES);
  return `Não há categoria nem subcategoria com esse nome. Cadastradas: ${names.join('; ') || 'nenhuma'}. Se uma delas for o mesmo assunto com outro nome, consulte de novo com ela; se o pedido for um item ou serviço que não é categoria, use listar_lancamentos com texto.`;
}

export interface CategoryMatch {
  /** Lançamentos da categoria ou da subcategoria encontrada. */
  where: Prisma.TransactionWhereInput;
  names: string[];
  categoryIds: string[];
  subcategoryIds: string[];
}

/**
 * Procura o nome nas categorias E nas subcategorias, pelo começo do termo e sem
 * acento ("aluguel" casa com "Aluguéis"). Um nome igual não encerra a busca:
 * a categoria "Manutenção" não pode esconder a subcategoria "Manutenção de
 * imóveis". Os nomes considerados vão na resposta.
 */
export async function matchCategories(db: ExtendedPrisma, companyId: string, term: string): Promise<CategoryMatch | null> {
  const needle = normalize(term);
  const stem = needle.slice(0, Math.max(4, needle.length - 2));
  const query = { where: { company_id: companyId, deleted_at: null }, select: { id: true, name: true } };
  const [categories, subcategories] = await Promise.all([db.category.findMany(query), db.subcategory.findMany(query)]);
  const all = [...categories, ...subcategories];
  const hit = (row: { name: string }) => normalize(row.name).includes(stem);
  const categoryIds = categories.filter(hit).map((row) => row.id);
  const subcategoryIds = subcategories.filter(hit).map((row) => row.id);
  if (!categoryIds.length && !subcategoryIds.length) return null;
  return {
    where: { OR: [{ category_id: { in: categoryIds } }, { subcategory_id: { in: subcategoryIds } }] },
    names: [...new Set(all.filter(hit).map((row) => row.name))],
    categoryIds,
    subcategoryIds,
  };
}
