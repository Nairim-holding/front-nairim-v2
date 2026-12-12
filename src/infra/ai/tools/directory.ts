/**
 * `buscar_cadastro`: acha imóvel, inquilino, proprietário ou fornecedor pelo nome. O modelo
 * recebe só a referência e pistas que não identificam ninguém; o nome real
 * aparece apenas na tela. Dados de locação só entram para quem pode vê-las.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import type { DataColumn, DataRow } from '@/core/ai/types';
import { loadProperties, matchProperties, PROPERTY_STATUS_LABEL } from './property-data';
import { defineTool, enumOf, found, nothingFound, parameters, STRING, type ToolContext } from './shared';

const MAX_MATCHES = 10;

const KIND = {
  imovel: { resource: 'properties', module: 'Imóveis', plural: 'imóveis', column: 'Imóvel', path: '/dashboard/imoveis' },
  inquilino: { resource: 'tenants', module: 'Inquilinos', plural: 'inquilinos', column: 'Inquilino', path: '/dashboard/inquilinos' },
  proprietario: { resource: 'owners', module: 'Proprietários', plural: 'proprietários', column: 'Proprietário', path: '/dashboard/proprietarios' },
  fornecedor: { resource: 'financial-suppliers', module: 'Fornecedores', plural: 'fornecedores', column: 'Fornecedor', path: '/dashboard/fornecedores' },
} as const;

interface Match {
  id: string;
  /** Vai para o modelo. */
  llm: Record<string, unknown>;
  /** Vai só para a tela. */
  cells: Record<string, string | number | null>;
}

async function search(kind: keyof typeof KIND, term: string, context: ToolContext): Promise<{ columns: DataColumn[]; matches: Match[] }> {
  const { db, companyId, today, refs, can } = context;
  const seesLeases = can('leases');
  const contains = { contains: term, mode: 'insensitive' as const };
  const activeLease = { deleted_at: null, status: { not: 'CANCELED' as const }, end_date: { gte: today } };
  const base = { company_id: companyId, deleted_at: null };
  const take = MAX_MATCHES + 1;
  const leaseColumn: DataColumn[] = seesLeases ? [{ key: 'contratos', label: 'Contratos vigentes', format: 'number' }] : [];

  if (kind === 'inquilino') {
    const rows = await db.tenant.findMany({
      where: { ...base, name: contains },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take,
      select: { id: true, name: true, leases: { where: activeLease, select: { property: { select: { id: true, title: true } } } } },
    });
    return {
      columns: [...leaseColumn, ...(seesLeases ? [{ key: 'imoveis', label: 'Imóvel alugado', format: 'text' as const }] : [])],
      matches: rows.map((row) => ({
        id: row.id,
        llm: {
          ref: refs.tag('tenant', row.id, row.name),
          ...(seesLeases ? {
            contratos_vigentes: row.leases.length,
            imoveis: row.leases.slice(0, 3).map((lease) => refs.tag('property', lease.property.id, lease.property.title)),
          } : {}),
        },
        cells: {
          nome: row.name,
          ...(seesLeases ? { contratos: row.leases.length, imoveis: row.leases.slice(0, 3).map((lease) => lease.property.title).join(', ') } : {}),
        },
      })),
    };
  }

  if (kind === 'fornecedor') {
    const rows = await db.supplier.findMany({
      where: { ...base, OR: [{ legal_name: contains }, { trade_name: contains }] },
      orderBy: [{ legal_name: 'asc' }, { id: 'asc' }],
      take,
      select: { id: true, legal_name: true, trade_name: true },
    });
    return {
      columns: [],
      matches: rows.map((row) => {
        const name = row.trade_name || row.legal_name;
        return { id: row.id, llm: { ref: refs.tag('supplier', row.id, name) }, cells: { nome: name } };
      }),
    };
  }

  if (kind === 'proprietario') {
    const rows = await db.owner.findMany({
      where: { ...base, name: contains },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take,
      select: {
        id: true, name: true,
        properties: { where: { deleted_at: null }, select: { id: true } },
        leases: { where: activeLease, select: { id: true } },
      },
    });
    return {
      columns: [{ key: 'qtd_imoveis', label: 'Imóveis', format: 'number' }, ...leaseColumn],
      matches: rows.map((row) => ({
        id: row.id,
        llm: {
          ref: refs.tag('owner', row.id, row.name),
          quantidade_de_imoveis: row.properties.length,
          ...(seesLeases ? { contratos_vigentes: row.leases.length } : {}),
        },
        cells: { nome: row.name, qtd_imoveis: row.properties.length, ...(seesLeases ? { contratos: row.leases.length } : {}) },
      })),
    };
  }

  // Imóvel: por nome OU endereço, sem acento ("Rua Alemanha, 280").
  const records = matchProperties(await loadProperties({ db, companyId, today }), term).slice(0, take);
  return {
    columns: [
      { key: 'endereco', label: 'Endereço', format: 'text' },
      { key: 'situacao', label: 'Situação', format: 'text' },
      ...leaseColumn,
    ],
    matches: records.map((record) => {
      const status = PROPERTY_STATUS_LABEL[record.status];
      return {
        id: record.id,
        llm: {
          ref: refs.tag('property', record.id, record.title),
          situacao: status,
          ...(seesLeases ? { contratos_vigentes: record.activeLeases } : {}),
        },
        cells: {
          nome: record.title,
          endereco: record.address || null,
          situacao: status,
          ...(seesLeases ? { contratos: record.activeLeases } : {}),
        },
      };
    }),
  };
}

export const directoryTool = defineTool({
  name: 'buscar_cadastro',
  description: 'Acha um imóvel (pelo nome ou pelo endereço), inquilino, proprietário ou fornecedor e devolve a referência dele, para usar nas outras consultas. Use sempre que a pergunta citar alguém ou algum imóvel pelo nome ou endereço.',
  parameters: parameters({
    tipo: enumOf('imovel', 'inquilino', 'proprietario', 'fornecedor'),
    termo: { ...STRING, description: 'Nome ou parte do nome; para imóvel, também parte do endereço, ex.: "Rua Alemanha, 280" (2 a 60 caracteres)' },
  }),
  schema: z.object({
    tipo: z.enum(['imovel', 'inquilino', 'proprietario', 'fornecedor']),
    termo: z.string().trim().min(2).max(60),
  }).strict(),
  resources: ['properties', 'tenants', 'owners', 'financial-suppliers'],
  resourceFor: (args) => KIND[args.tipo].resource,
  progress: 'Procurando no cadastro',
  async execute(args, context) {
    const kind = KIND[args.tipo];
    const where = args.tipo === 'imovel' ? 'no nome ou endereço' : 'no nome';
    const source = { module: kind.module, label: `Cadastro de ${kind.plural} com "${args.termo}" ${where}`, href: kind.path };
    const { columns, matches } = await search(args.tipo, args.termo, context);
    if (!matches.length) return nothingFound(source);

    const shown = matches.slice(0, MAX_MATCHES);
    const truncated = matches.length > MAX_MATCHES;
    const rows: DataRow[] = shown.map((match) => ({ id: match.id, href: `${kind.path}/visualizar/${match.id}`, cells: match.cells }));
    return found({
      source,
      total: shown.length,
      truncated,
      rowCount: shown.length,
      data: { encontrados: shown.map((match) => match.llm) },
      block: {
        kind: 'table',
        title: kind.module,
        total: shown.length,
        truncated,
        columns: [{ key: 'nome', label: kind.column, format: 'text' }, ...columns],
        rows,
      },
    });
  },
});
