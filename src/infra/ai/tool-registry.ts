/**
 * Ferramentas que o assistente pode usar e sua execução isolada por empresa e
 * por permissão.
 *
 * Invariantes:
 *  - a empresa vem de quem cria o executor (a sessão), nunca dos argumentos;
 *  - cada execução abre o contexto de tenant explicitamente (o AsyncLocalStorage
 *    pode se perder dentro de um stream);
 *  - a permissão é conferida de novo a cada chamada.
 *
 * Camada: infra.
 */
import type { LlmToolDefinition } from '@/core/ai/llm-client';
import type { ToolOutcome, ToolRunner, WebSearchClient } from '@/core/ai/ports';
import type { ExtendedPrisma } from '@/infra/database/prisma';
import { getCurrentCompanyId, runWithTenant } from '@/infra/database/tenant-context';
import { accountBalanceTool } from './tools/balances';
import { calculatorTool } from './tools/calculator';
import { cardInvoiceTool } from './tools/cards';
import { comparePeriodsTool } from './tools/compare';
import { directoryTool } from './tools/directory';
import { financialSummaryTool, transactionListTool } from './tools/financial';
import { incomeByPropertyTool } from './tools/income-by-property';
import { investmentSummaryTool } from './tools/investments';
import { iptuDueTool } from './tools/iptu';
import { leaseListTool, overdueRentTool } from './tools/leases';
import { portfolioTool } from './tools/portfolio';
import { portfolioGroupsTool } from './tools/portfolio-groups';
import { portfolioValueTool, propertyDetailTool, propertyListTool } from './tools/properties';
import { repairListTool } from './tools/repairs';
import { ToolInputError, ToolLimitError, type ChatTool } from './tools/shared';
import { propertyValuationTool } from './tools/valuation';
import { webSearchTool } from './tools/web-search';

/** Ordem fixa: faz parte do prefixo que o cache do provedor reaproveita. */
export const CHAT_TOOLS: readonly ChatTool[] = [
  portfolioTool,
  leaseListTool,
  overdueRentTool,
  financialSummaryTool,
  transactionListTool,
  directoryTool,
  propertyListTool,
  portfolioValueTool,
  propertyDetailTool,
  propertyValuationTool,
  iptuDueTool,
  comparePeriodsTool,
  portfolioGroupsTool,
  repairListTool,
  incomeByPropertyTool,
  cardInvoiceTool,
  investmentSummaryTool,
  accountBalanceTool,
  calculatorTool,
  webSearchTool,
];

const MODULE_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  leases: 'Locações',
  'financial-reports': 'Relatórios financeiros',
  'financial-transactions': 'Lançamentos',
  properties: 'Imóveis',
  tenants: 'Inquilinos',
  owners: 'Proprietários',
  repairs: 'Reparos',
  'financial-suppliers': 'Fornecedores',
  'financial-cards': 'Cartões',
  investments: 'Investimentos',
  'financial-institutions': 'Instituições financeiras',
};

export type ViewAccess = (resource: string) => boolean;

export interface ToolRunnerOptions {
  companyId: string;
  db: ExtendedPrisma;
  today(): Date;
  /** Permissões no início do pedido (decidem o que o modelo enxerga). */
  access: ViewAccess;
  /** Sem ela, a pesquisa na internet não é oferecida. */
  web?: WebSearchClient;
  /** Permissões relidas antes de cada consulta. */
  loadAccess(): Promise<ViewAccess>;
  onError?(tool: string, error: unknown): void;
}

const failure = (status: ToolOutcome['status'], llm: Record<string, unknown>): ToolOutcome => ({ status, llm, rowCount: 0 });

export function toDefinition(tool: ChatTool): LlmToolDefinition {
  return { type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } };
}

export function createToolRunner(options: ToolRunnerOptions): ToolRunner {
  const resources = [...new Set(CHAT_TOOLS.flatMap((tool) => tool.resources))];
  // Ferramenta sem recurso (cálculo) só vale para quem pode consultar algum módulo.
  const canQuery = (can: ViewAccess) => CHAT_TOOLS.some((tool) => tool.resources.some(can));
  const available = (tool: ChatTool) => !tool.needsWeb || Boolean(options.web);
  const visible = (tool: ChatTool) => available(tool)
    && (tool.resources.length ? tool.resources.some(options.access) : canQuery(options.access));
  return {
    definitions: CHAT_TOOLS.filter(visible).map(toDefinition),
    deniedModules: resources.filter((resource) => !options.access(resource)).map((resource) => MODULE_LABELS[resource]),
    progressLabel: (name) => CHAT_TOOLS.find((tool) => tool.name === name)?.progress ?? 'Consultando dados',

    async run(name, rawArguments, refs, grounded = new Set<number>()) {
      const tool = CHAT_TOOLS.find((item) => item.name === name);
      if (!tool || !available(tool)) return failure('invalid', { erro: 'ferramenta_desconhecida' });

      let raw: unknown;
      try {
        raw = JSON.parse(rawArguments || '{}');
      } catch {
        return failure('invalid', { erro: 'parametro_invalido', detalhe: 'Os argumentos não são um JSON válido.' });
      }
      const prepared = tool.prepare(raw);
      if (!prepared.ok) return failure('invalid', { erro: 'parametro_invalido', detalhe: prepared.detail });

      try {
        const can = await options.loadAccess();
        if (prepared.resource === null ? !canQuery(can) : !can(prepared.resource)) {
          return failure('forbidden', { erro: 'sem_permissao', modulo: prepared.resource ? MODULE_LABELS[prepared.resource] : undefined });
        }
        return await runWithTenant(options.companyId, async () => {
          if (getCurrentCompanyId() !== options.companyId) throw new Error('Contexto de empresa inconsistente.');
          return prepared.execute({
            db: options.db, companyId: options.companyId, today: options.today(), refs, can, grounded, web: options.web,
          });
        });
      } catch (error) {
        if (error instanceof ToolInputError) return failure('invalid', { erro: 'parametro_invalido', detalhe: error.message });
        if (error instanceof ToolLimitError) return failure('invalid', { erro: 'volume_excedido', detalhe: 'Peça um período menor.' });
        options.onError?.(tool.name, error);
        return failure('error', { erro: 'falha_na_consulta' });
      }
    },
  };
}
