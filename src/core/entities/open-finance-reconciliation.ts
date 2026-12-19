import type { OpenFinanceMovement, OpenFinancePeriod } from '@/core/entities/open-finance';

export const MATCH_DAYS = 7;
export const DAY_MS = 86_400_000;

export function canReconcile(movement: OpenFinanceMovement) {
  const cents = Math.round(Math.abs(movement.amount) * 100);
  return movement.currency === 'BRL' && cents > 0 && Number.isSafeInteger(cents)
    && cents / 100 === Math.abs(movement.amount);
}

/**
 * Repasse de locação: o banco credita o líquido de uma locação
 * (aluguel + IPTU + condomínio − IRRF − comissão), que não é igual a nenhum lançamento sozinho.
 */
export interface LeaseGroup {
  leaseId: string;
  institutionId: string;
  property: string;
  tenant: string;
  dueDate: string;
  gross: number;
  iptu: number;
  condominium: number;
  withholding: number;
  commission: number;
  net: number;
  pending: number;
}

export interface LeaseGroupMatch extends LeaseGroup {
  rentTransactionId: string;
  pendingIds: string[];
  transactionIds: string[];
}

/** Só o resumo vai ao navegador; os IDs são recalculados no servidor ao confirmar. */
export function publicLeaseGroup(match: LeaseGroupMatch): LeaseGroup {
  const { leaseId, institutionId, property, tenant, dueDate, gross, iptu, condominium, withholding, commission, net, pending } = match;
  return { leaseId, institutionId, property, tenant, dueDate, gross, iptu, condominium, withholding, commission, net, pending };
}

/** Mesma tolerância de "Identificar crédito": o líquido vem de percentuais. */
export function netMatches(group: Pick<LeaseGroup, 'net'>, amount: number) {
  return amount > 0 && Math.abs(Math.round(group.net * 100) - Math.round(amount * 100)) <= 2;
}

export interface StatementRow extends OpenFinanceMovement {
  period: OpenFinancePeriod;
  linked: string | null;
  leases: LeaseGroup[];
  matches: { id: string; institutionId: string; description: string; date: string; status: 'COMPLETED' | 'PENDING' }[];
}

const filler = new Set(['do', 'da', 'de', 'dos', 'das', 'e', 'sa', 's', 'a', 'empresas', 'empresa', 'pj', 'pf', 'conta', 'corrente']);

function nameKey(name: string) {
  const parts = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const words = parts.filter(w => !filler.has(w));
  return { full: words.join(' '), acronym: words.length > 1 ? words.map(w => w[0]).join('') : '' };
}

/** O nome que o banco informa raramente é igual ao cadastro ("Banco do Brasil Empresas" × "BB"). */
export function sameBank(bankName: string, institutionName: string) {
  const bank = nameKey(bankName);
  const own = nameKey(institutionName);
  if (!bank.full || !own.full) return false;
  const compact = own.full.replace(/ /g, '');
  return bank.full === own.full || (` ${own.full} `).includes(` ${bank.full} `) || (` ${bank.full} `).includes(` ${own.full} `)
    || (!!bank.acronym && (compact === bank.acronym || own.full.split(' ').includes(bank.acronym)))
    || (!!own.acronym && bank.full.replace(/ /g, '') === own.acronym);
}

/** Escolha anterior, depois nome do banco e, no empate, a instituição com mais lançamentos compatíveis. */
export function guessInstitution(bankName: string, institutions: Option[], rows: Pick<StatementRow, 'matches'>[], remembered?: string | null) {
  if (remembered && institutions.some(i => i.id === remembered)) return remembered;
  if (institutions.length === 1) return institutions[0].id;
  const hits = (id: string) => rows.filter(r => r.matches.some(m => m.institutionId === id)).length;
  const byHits = (list: Option[]) => {
    const ranked = list.map(i => ({ id: i.id, hits: hits(i.id) })).sort((a, b) => b.hits - a.hits);
    return ranked.length === 1 || (ranked[0] && ranked[0].hits > ranked[1].hits) ? ranked[0].id : '';
  };
  const named = institutions.filter(i => sameBank(bankName, i.name));
  if (named.length) return byHits(named);
  const best = byHits(institutions);
  return best && hits(best) > 0 ? best : '';
}

export interface MovementReference {
  period: OpenFinancePeriod;
  movementId: string;
  institutionId: string;
  amount: number;
  date: string;
}

export interface Option { id: string; name: string }
export interface Classification {
  category_id: string;
  subcategory_id: string | null;
  center_id: string | null;
  supplier_id: string | null;
}
export interface Catalog {
  categories: Option[];
  subcategories: (Option & { category_id: string })[];
  centers: Option[];
  suppliers: Option[];
}
export interface HistoryEntry extends Classification {
  description: string;
}

export interface Candidate {
  id: string;
  description: string;
  institutionId: string;
  date: string;
  amount: number;
  status: 'COMPLETED' | 'PENDING';
  version: string;
  transfer: boolean;
}

export interface ReconciliationData {
  linked: Map<string, string>;
  candidates: Candidate[];
}

export type Decision =
  | { kind: 'link'; transactionId: string; version: string }
  | { kind: 'lease'; leaseId: string }
  | { kind: 'create'; classification: Classification; description: string; eventDate: string; reviewedIds: string[] };

export type ViewAccess = (resource: string) => boolean;
