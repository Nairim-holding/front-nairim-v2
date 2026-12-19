/**
 * `carteira_agrupada`: a carteira de imóveis e de aluguéis agrupada por
 * proprietário, imobiliária, tipo de imóvel, cidade ou bairro. Responde "quanto
 * rende cada proprietário", "quanto pago de comissão por imobiliária", "quantos
 * imóveis por cidade".
 *
 * Nomes de proprietários e imobiliárias vão ao modelo como referência; tipo,
 * cidade e bairro são rótulos agregados (nunca um endereço).
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { rankingChart } from '@/core/ai/charts';
import { formatBRL, sumMoney } from '@/core/ai/format';
import { effectiveStatus } from './property-data';
import { monthlyCommission } from './properties';
import {
  assertScan, defineTool, enumOf, found, INTEGER, limitArg, MAX_SCAN_ROWS, nothingFound, nullable, parameters,
} from './shared';

const GROUPS = ['proprietario', 'imobiliaria', 'tipo', 'cidade', 'bairro'] as const;
type GroupBy = (typeof GROUPS)[number];
const GROUP_LABEL: Record<GroupBy, string> = {
  proprietario: 'Proprietário', imobiliaria: 'Imobiliária', tipo: 'Tipo de imóvel', cidade: 'Cidade', bairro: 'Bairro',
};
const NONE = { id: 'none', name: 'Não informado' } as const;

interface Group {
  id: string;
  name: string;
  properties: number;
  occupied: number;
  available: number;
  leases: number;
  rents: number[];
  commissions: number[];
}

export const portfolioGroupsTool = defineTool({
  name: 'carteira_agrupada',
  description: 'Carteira agrupada por proprietário, imobiliária, tipo de imóvel, cidade ou bairro: quantos imóveis (ocupados e disponíveis), contratos vigentes, aluguel mensal e comissão mensal da imobiliária de cada grupo, do maior para o menor aluguel. Use para "quanto rende cada proprietário", "quanto pago de comissão por imobiliária", "quantos imóveis tenho em cada cidade/tipo". Imóveis vendidos não entram.',
  parameters: parameters({
    agrupar_por: enumOf(...GROUPS),
    limite: nullable(INTEGER, 'De 1 a 50 (null = 20)'),
  }),
  schema: z.object({
    agrupar_por: z.enum(GROUPS),
    limite: limitArg,
  }).strict(),
  resources: ['properties'],
  progress: 'Agrupando a carteira',
  async execute(args, { db, companyId, today, refs, can }) {
    const by = args.agrupar_por;
    const seesLeases = can('leases');
    const source = {
      module: 'Imóveis',
      label: `Carteira de imóveis por ${GROUP_LABEL[by].toLowerCase()} em ${today.toISOString().slice(0, 10).split('-').reverse().join('/')}`,
      href: '/dashboard/imoveis',
    };

    const properties = await db.property.findMany({
      where: { company_id: companyId, deleted_at: null },
      select: {
        id: true,
        owner: { select: { id: true, name: true } },
        agency: { select: { id: true, trade_name: true } },
        type: { select: { id: true, description: true } },
        values: { where: { deleted_at: null }, orderBy: { created_at: 'desc' }, take: 1, select: { status: true } },
        addresses: {
          where: { deleted_at: null },
          orderBy: { created_at: 'asc' },
          take: 1,
          select: { address: { select: { city: true, district: true } } },
        },
        leases: {
          where: { deleted_at: null },
          select: {
            status: true, start_date: true, end_date: true, rent_amount: true, commission_amount: true, agency_commission: true,
            agency: { select: { id: true, trade_name: true } },
          },
        },
      },
      take: MAX_SCAN_ROWS,
    });
    assertScan(properties);

    const groups = new Map<string, Group>();
    const groupOf = (id: string, name: string): Group => {
      const existing = groups.get(id);
      if (existing) return existing;
      const created: Group = { id, name, properties: 0, occupied: 0, available: 0, leases: 0, rents: [], commissions: [] };
      groups.set(id, created);
      return created;
    };
    const trimmed = (text: string | null | undefined) => (text ?? '').trim();

    for (const property of properties) {
      const status = effectiveStatus(property.values[0]?.status, property.leases, today);
      const address = property.addresses[0]?.address;
      const propertyKey = ((): { id: string; name: string } => {
        switch (by) {
          case 'proprietario': return { id: property.owner.id, name: property.owner.name };
          case 'imobiliaria': return property.agency ? { id: property.agency.id, name: property.agency.trade_name } : { id: NONE.id, name: 'Sem imobiliária' };
          case 'tipo': return { id: property.type.id, name: property.type.description };
          case 'cidade': return trimmed(address?.city) ? { id: trimmed(address?.city).toLowerCase(), name: trimmed(address?.city) } : NONE;
          case 'bairro': return trimmed(address?.district) ? { id: trimmed(address?.district).toLowerCase(), name: trimmed(address?.district) } : NONE;
        }
      })();

      if (status !== 'SOLD') {
        const group = groupOf(propertyKey.id, propertyKey.name);
        group.properties += 1;
        if (status === 'OCCUPIED') group.occupied += 1;
        else group.available += 1;
      }
      if (status === 'SOLD' || !seesLeases) continue;

      for (const lease of property.leases) {
        if (lease.status === 'CANCELED' || lease.start_date > today || lease.end_date < today) continue;
        // A comissão é do contrato: na visão por imobiliária vale a imobiliária do contrato (ou a do imóvel, se o contrato não tiver).
        const leaseKey = by === 'imobiliaria'
          ? (lease.agency ?? property.agency
            ? { id: (lease.agency ?? property.agency)!.id, name: (lease.agency ?? property.agency)!.trade_name }
            : { id: NONE.id, name: 'Sem imobiliária' })
          : propertyKey;
        const group = groupOf(leaseKey.id, leaseKey.name);
        group.leases += 1;
        const rent = Number(lease.rent_amount);
        group.rents.push(rent);
        const commission = monthlyCommission(
          rent,
          lease.agency_commission === null ? null : Number(lease.agency_commission),
          lease.commission_amount === null ? null : Number(lease.commission_amount),
        );
        if (commission !== null) group.commissions.push(commission);
      }
    }

    const ranked = [...groups.values()]
      .filter((group) => group.properties > 0 || group.leases > 0)
      .map((group) => ({ ...group, rent: sumMoney(group.rents), commission: sumMoney(group.commissions) }))
      .sort((a, b) => b.rent - a.rent || b.properties - a.properties || a.name.localeCompare(b.name, 'pt-BR'));
    if (!ranked.length) return nothingFound(source);

    const shown = ranked.slice(0, args.limite);
    const refType = by === 'proprietario' ? 'owner' : by === 'imobiliaria' ? 'agency' : null;
    const nameFor = (group: (typeof ranked)[number]) => (refType && group.id !== NONE.id ? refs.tag(refType, group.id, group.name) : group.name);
    const totalProperties = ranked.reduce((sum, group) => sum + group.properties, 0);
    const totalRent = sumMoney(ranked.map((group) => group.rent));
    const totalCommission = sumMoney(ranked.map((group) => group.commission));

    return found({
      source,
      total: ranked.length,
      truncated: ranked.length > shown.length,
      rowCount: shown.length,
      data: {
        agrupado_por: by,
        grupos: ranked.length,
        imoveis_na_carteira: totalProperties,
        ...(seesLeases ? {
          aluguel_mensal_total_formatado: formatBRL(totalRent),
          comissao_mensal_total_formatado: formatBRL(totalCommission),
          aviso: 'Aluguel e comissão consideram só os contratos vigentes hoje; a comissão vem do valor ou percentual gravado em cada contrato.',
        } : {}),
        itens: shown.map((group) => ({
          [by === 'proprietario' ? 'proprietario' : by === 'imobiliaria' ? 'imobiliaria' : 'grupo']: nameFor(group),
          imoveis: group.properties,
          ocupados: group.occupied,
          disponiveis: group.available,
          ...(seesLeases ? {
            contratos_vigentes: group.leases,
            aluguel_mensal_formatado: formatBRL(group.rent),
            comissao_mensal_formatado: formatBRL(group.commission),
          } : {}),
        })),
      },
      block: {
        kind: 'table',
        title: `Carteira por ${GROUP_LABEL[by].toLowerCase()}`,
        total: ranked.length,
        truncated: ranked.length > shown.length,
        columns: [
          { key: 'grupo', label: GROUP_LABEL[by], format: 'text' },
          { key: 'imoveis', label: 'Imóveis', format: 'number' },
          { key: 'ocupados', label: 'Ocupados', format: 'number' },
          { key: 'disponiveis', label: 'Disponíveis', format: 'number' },
          ...(seesLeases ? [
            { key: 'contratos', label: 'Contratos', format: 'number' as const },
            { key: 'aluguel', label: 'Aluguel mensal', format: 'currency' as const },
            { key: 'comissao', label: 'Comissão mensal', format: 'currency' as const },
          ] : []),
        ],
        rows: shown.map((group) => ({
          id: group.id,
          cells: {
            grupo: group.name,
            imoveis: group.properties,
            ocupados: group.occupied,
            disponiveis: group.available,
            ...(seesLeases ? { contratos: group.leases, aluguel: group.rent, comissao: group.commission } : {}),
          },
        })),
      },
      // Com contratos, o aluguel mensal; sem acesso a eles, a quantidade de imóveis.
      charts: [seesLeases
        ? rankingChart({
          title: `Aluguel mensal por ${GROUP_LABEL[by].toLowerCase()}`,
          subtitle: 'Contratos vigentes hoje',
          valueName: 'Aluguel mensal',
          tone: 'income',
          items: ranked.filter((group) => group.rent > 0).map((group) => ({ label: group.name, value: group.rent })),
        })
        : rankingChart({
          title: `Imóveis por ${GROUP_LABEL[by].toLowerCase()}`,
          format: 'number',
          valueName: 'Imóveis',
          tone: 'neutral',
          items: [...ranked].sort((a, b) => b.properties - a.properties).map((group) => ({ label: group.name, value: group.properties })),
        })],
    });
  },
});
