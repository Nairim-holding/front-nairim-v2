/**
 * `resumo_carteira`: retrato de hoje da carteira. Segue a regra de ocupação do
 * Dashboard, mas sem a reconciliação que grava no banco (aqui é só leitura).
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { formatBRL, formatDateBR, formatPercentBR, sumMoney } from '@/core/ai/format';
import { assertScan, defineTool, found, MAX_SCAN_ROWS, nothingFound, parameters } from './shared';

export const portfolioTool = defineTool({
  name: 'resumo_carteira',
  description: 'Retrato de hoje da carteira: imóveis por situação (ocupados, disponíveis, vendidos), taxa de ocupação, contratos vigentes, aluguel mensal contratado e contratos que terminam nos próximos 30 dias. Use para perguntas sobre imóveis vagos, ocupação ou tamanho da carteira.',
  parameters: parameters({}),
  schema: z.object({}).strict(),
  resources: ['dashboard'],
  progress: 'Consultando a carteira de imóveis',
  async execute(_args, { db, companyId, today }) {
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

    const statuses = properties.map((property) => {
      const status = property.values[0]?.status ?? 'AVAILABLE';
      const live = property.leases.filter((lease) => lease.status !== 'CANCELED');
      const released = status === 'OCCUPIED' && live.length > 0 && live.every((lease) => lease.end_date < today);
      return released ? 'AVAILABLE' : status;
    });
    const count = (status: string) => statuses.filter((item) => item === status).length;
    const occupied = count('OCCUPIED');
    const available = count('AVAILABLE');
    const sold = count('SOLD');
    const rentable = properties.length - sold;
    const occupancy = rentable ? Math.round((occupied / rentable) * 1000) / 10 : 0;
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
        contratos_vigentes: leases.length,
        aluguel_mensal_contratado_formatado: formatBRL(monthlyRent),
        contratos_terminando_em_30_dias: ending,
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
          { label: 'Contratos vigentes', value: leases.length, format: 'number' },
          { label: 'Aluguel mensal contratado', value: monthlyRent, format: 'currency' },
          { label: 'Terminam em 30 dias', value: ending, format: 'number' },
        ],
      },
    });
  },
});
