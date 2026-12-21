/**
 * `resumo_carteira`: retrato de hoje da carteira. Segue a regra de ocupação do
 * Dashboard, mas sem a reconciliação que grava no banco (aqui é só leitura).
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { donutChart } from '@/core/ai/charts';
import { formatBRL, formatDateBR, formatPercentBR, sumMoney } from '@/core/ai/format';
import { effectiveStatus } from './property-data';
import { assertScan, defineTool, found, MAX_SCAN_ROWS, nothingFound, parameters } from './shared';

export const portfolioTool = defineTool({
  name: 'resumo_carteira',
  description: 'Retrato de hoje da carteira: imóveis por situação (ocupados, disponíveis, vendidos), taxa de ocupação e taxa de vacância (física), contratos vigentes, aluguel mensal contratado e contratos que terminam nos próximos 30 dias. Também conta os cadastros (proprietários, inquilinos, imobiliárias, fornecedores). Use para QUANTOS imóveis estão vagos, ocupação, tamanho da carteira ou "quantos inquilinos/proprietários tenho". Para saber QUAIS imóveis (nomes e endereços), use a lista de imóveis.',
  parameters: parameters({}),
  schema: z.object({}).strict(),
  resources: ['dashboard'],
  progress: 'Consultando a carteira de imóveis',
  async execute(_args, { db, companyId, today, can }) {
    const active = { company_id: companyId, deleted_at: null };
    // Só conta o cadastro dos módulos que o usuário pode consultar.
    const registries = await Promise.all([
      can('owners') ? db.owner.count({ where: active }) : null,
      can('tenants') ? db.tenant.count({ where: active }) : null,
      can('agencies') ? db.agency.count({ where: active }) : null,
      can('financial-suppliers') ? db.supplier.count({ where: active }) : null,
    ]);
    const [owners, tenants, agencies, suppliers] = registries;
    const [properties, leases] = await Promise.all([
      db.property.findMany({
        where: { company_id: companyId, deleted_at: null },
        select: {
          values: { where: { deleted_at: null }, orderBy: { created_at: 'desc' }, take: 1, select: { status: true } },
          leases: { where: { deleted_at: null }, select: { status: true, end_date: true } },
        },
        take: MAX_SCAN_ROWS,
      }),
      db.lease.findMany({
        where: {
          company_id: companyId, deleted_at: null, status: { not: 'CANCELED' },
          start_date: { lte: today }, end_date: { gte: today },
        },
        select: { rent_amount: true, end_date: true },
        take: MAX_SCAN_ROWS,
      }),
    ]);
    assertScan(properties, leases);

    const source = { module: 'Dashboard', label: `Carteira em ${formatDateBR(today)}`, href: '/dashboard' };
    if (!properties.length && !leases.length) return nothingFound(source);

    const statuses = properties.map((property) => effectiveStatus(property.values[0]?.status, property.leases, today));
    const count = (status: string) => statuses.filter((item) => item === status).length;
    const occupied = count('OCCUPIED');
    const available = count('AVAILABLE');
    const sold = count('SOLD');
    const rentable = properties.length - sold;
    const occupancy = rentable ? Math.round((occupied / rentable) * 1000) / 10 : 0;
    // Vacância física = disponíveis ÷ imóveis que podem ser alugados (regra do Dashboard).
    const vacancy = rentable ? Math.round((available / rentable) * 1000) / 10 : 0;
    const others = rentable - occupied - available;
    const monthlyRent = sumMoney(leases.map((lease) => Number(lease.rent_amount)));
    const inThirtyDays = new Date(today.getTime() + 30 * 86_400_000);
    const ending = leases.filter((lease) => lease.end_date <= inThirtyDays).length;

    return found({
      source,
      total: properties.length,
      rowCount: 1,
      data: {
        imoveis_cadastrados: properties.length,
        imoveis_ocupados: occupied,
        imoveis_disponiveis: available,
        imoveis_vendidos: sold,
        taxa_de_ocupacao_formatado: formatPercentBR(occupancy),
        taxa_de_vacancia_formatado: formatPercentBR(vacancy),
        contratos_vigentes: leases.length,
        aluguel_mensal_contratado_formatado: formatBRL(monthlyRent),
        contratos_terminando: { prazo: 'próximos 30 dias', quantidade: ending },
        ...(owners !== null ? { proprietarios_cadastrados: owners } : {}),
        ...(tenants !== null ? { inquilinos_cadastrados: tenants } : {}),
        ...(agencies !== null ? { imobiliarias_cadastradas: agencies } : {}),
        ...(suppliers !== null ? { fornecedores_cadastrados: suppliers } : {}),
      },
      block: {
        kind: 'metrics',
        title: 'Carteira hoje',
        metrics: [
          { label: 'Imóveis', value: properties.length, format: 'number' },
          { label: 'Ocupados', value: occupied, format: 'number' },
          { label: 'Disponíveis', value: available, format: 'number' },
          { label: 'Vendidos', value: sold, format: 'number' },
          { label: 'Ocupação', value: occupancy, format: 'percent' },
          { label: 'Vacância', value: vacancy, format: 'percent' },
          { label: 'Contratos vigentes', value: leases.length, format: 'number' },
          { label: 'Aluguel mensal contratado', value: monthlyRent, format: 'currency' },
          { label: 'Terminam em 30 dias', value: ending, format: 'number' },
          ...(owners !== null ? [{ label: 'Proprietários', value: owners, format: 'number' as const }] : []),
          ...(tenants !== null ? [{ label: 'Inquilinos', value: tenants, format: 'number' as const }] : []),
          ...(agencies !== null ? [{ label: 'Imobiliárias', value: agencies, format: 'number' as const }] : []),
          ...(suppliers !== null ? [{ label: 'Fornecedores', value: suppliers, format: 'number' as const }] : []),
        ],
      },
      charts: [donutChart({
        title: 'Situação dos imóveis',
        subtitle: `Hoje, ${formatDateBR(today)} · vendidos fora da conta`,
        format: 'number',
        slices: [
          { name: 'Ocupados', value: occupied, tone: 'income' },
          { name: 'Disponíveis', value: available, tone: 'expense' },
          { name: 'Outras situações', value: others, tone: 'neutral' },
        ],
        center: { value: vacancy, label: 'vacância', format: 'percent' },
      })],
    });
  },
});
