/**
 * Nomes cadastrados da empresa que o usuário pode ver (inquilinos, proprietários,
 * fornecedores, imobiliárias e imóveis). Serve para trocar por referência os
 * nomes que a pessoa digitar na pergunta, antes de ela ir ao provedor de IA.
 * Só entram os módulos que o usuário já consulta, para a referência nunca
 * revelar um nome completo a quem não teria acesso a ele.
 *
 * Camada: infra.
 */
import type { NameEntry } from '@/core/ai/pseudonymizer';
import type { ExtendedPrisma } from '@/infra/database/prisma';
import type { ViewAccess } from './tool-registry';

/** Teto por tipo: acima disso a troca cobre só os primeiros cadastros (por ordem de nome). */
const LIMIT = 5000;

export async function loadNameDirectory(db: ExtendedPrisma, companyId: string, can: ViewAccess): Promise<NameEntry[]> {
  const base = { company_id: companyId, deleted_at: null };
  const [tenants, owners, suppliers, agencies, properties] = await Promise.all([
    can('tenants') ? db.tenant.findMany({ where: base, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: LIMIT }) : [],
    can('owners') ? db.owner.findMany({ where: base, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: LIMIT }) : [],
    can('financial-suppliers')
      ? db.supplier.findMany({ where: base, select: { id: true, legal_name: true, trade_name: true }, orderBy: { legal_name: 'asc' }, take: LIMIT })
      : [],
    can('agencies')
      ? db.agency.findMany({ where: base, select: { id: true, legal_name: true, trade_name: true }, orderBy: { trade_name: 'asc' }, take: LIMIT })
      : [],
    can('properties') ? db.property.findMany({ where: base, select: { id: true, title: true }, orderBy: { title: 'asc' }, take: LIMIT }) : [],
  ]);
  const entries: NameEntry[] = [];
  for (const row of tenants) entries.push({ entityType: 'tenant', entityId: row.id, label: row.name });
  for (const row of owners) entries.push({ entityType: 'owner', entityId: row.id, label: row.name });
  for (const row of suppliers) {
    // Nome fantasia é o que a ferramenta de busca mostra; a razão social também identifica.
    entries.push({ entityType: 'supplier', entityId: row.id, label: row.trade_name || row.legal_name });
    if (row.trade_name && row.legal_name !== row.trade_name) entries.push({ entityType: 'supplier', entityId: row.id, label: row.legal_name });
  }
  for (const row of agencies) {
    entries.push({ entityType: 'agency', entityId: row.id, label: row.trade_name });
    if (row.legal_name !== row.trade_name) entries.push({ entityType: 'agency', entityId: row.id, label: row.legal_name });
  }
  for (const row of properties) entries.push({ entityType: 'property', entityId: row.id, label: row.title });
  return entries;
}
