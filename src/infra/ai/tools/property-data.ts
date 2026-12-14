/**
 * Leitura de imóveis para as ferramentas do assistente: carrega a carteira da
 * empresa, aplica a regra de situação do Dashboard e acha imóveis por nome ou
 * endereço (sem acento e sem depender de "Rua" ou "Av.").
 *
 * Camada: infra.
 */
import { assertScan, MAX_SCAN_ROWS, normalizeText, type ToolContext } from './shared';

export type PropertyStatusKey = 'OCCUPIED' | 'AVAILABLE' | 'SOLD';

export const PROPERTY_STATUS_LABEL: Record<PropertyStatusKey, string> = {
  OCCUPIED: 'Ocupado',
  AVAILABLE: 'Disponível',
  SOLD: 'Vendido',
};

export const propertyHref = (id: string) => `/dashboard/imoveis/visualizar/${id}`;

type NumericLike = number | string | { toString(): string };

/** Forma mínima de uma linha lida do banco (facilita testar sem o Prisma). */
export interface PropertyRow {
  id: string;
  title: string;
  values: { status: PropertyStatusKey; purchase_date: Date | null; purchase_value: NumericLike | null; market_value: NumericLike | null }[];
  leases: { status: string; end_date: Date }[];
  addresses: { address: { street: string; number: string; district: string; city: string; state: string } }[];
  owner?: { id: string; name: string };
  bedrooms?: number;
  bathrooms?: number;
  garage_spaces?: number;
  area_total?: number;
  area_built?: number;
  furnished?: boolean;
}

export interface PropertyRecord {
  id: string;
  title: string;
  /** Situação de hoje, pela regra do Dashboard. */
  status: PropertyStatusKey;
  /** Só para a tela: o endereço nunca vai ao modelo. */
  address: string;
  /** Palavras de busca (nome e endereço), sem acento. */
  words: string[];
  purchaseDate: Date | null;
  purchaseValue: number | null;
  /** "Valor Venal" do cadastro do imóvel. */
  assessedValue: number | null;
  activeLeases: number;
  ownerId: string | null;
  /** Só para a tela: ao modelo vai a referência. */
  ownerName: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  garageSpaces: number | null;
  areaTotal: number | null;
  areaBuilt: number | null;
  furnished: boolean | null;
  /** Dia em que o imóvel ficou vago (dia seguinte ao fim do último contrato); null se não há contrato anterior. */
  vacantSince: Date | null;
}

/** Ocupado cujos contratos já terminaram conta como disponível — a mesma regra do Dashboard. */
export function effectiveStatus(
  status: PropertyStatusKey | undefined,
  leases: { status: string; end_date: Date }[],
  today: Date,
): PropertyStatusKey {
  const current = status ?? 'AVAILABLE';
  const live = leases.filter((lease) => lease.status !== 'CANCELED');
  const released = current === 'OCCUPIED' && live.length > 0 && live.every((lease) => lease.end_date < today);
  return released ? 'AVAILABLE' : current;
}

const tokenize = (text: string) => normalizeText(text).split(/[^a-z0-9]+/).filter(Boolean);
const optionalNumber = (value: NumericLike | null | undefined) => (value === null || value === undefined ? null : Number(value));

function formatAddress(address: PropertyRow['addresses'][number]['address'] | undefined): string {
  if (!address) return '';
  const street = [address.street, address.number].filter(Boolean).join(', ');
  const place = [address.city, address.state].filter(Boolean).join('/');
  return [street, address.district, place].filter(Boolean).join(' – ');
}

export function toPropertyRecord(row: PropertyRow, today: Date): PropertyRecord {
  const value = row.values[0];
  const address = row.addresses[0]?.address;
  const status = effectiveStatus(value?.status, row.leases, today);
  const ended = row.leases.filter((lease) => lease.status !== 'CANCELED' && lease.end_date <= today).map((lease) => lease.end_date.getTime());
  return {
    id: row.id,
    title: row.title,
    status,
    address: formatAddress(address),
    words: tokenize([row.title, address?.street, address?.number, address?.district, address?.city].filter(Boolean).join(' ')),
    purchaseDate: value?.purchase_date ?? null,
    purchaseValue: optionalNumber(value?.purchase_value),
    assessedValue: optionalNumber(value?.market_value),
    activeLeases: row.leases.filter((lease) => lease.status !== 'CANCELED' && lease.end_date >= today).length,
    ownerId: row.owner?.id ?? null,
    ownerName: row.owner?.name ?? null,
    bedrooms: row.bedrooms ?? null,
    bathrooms: row.bathrooms ?? null,
    garageSpaces: row.garage_spaces ?? null,
    areaTotal: row.area_total ?? null,
    areaBuilt: row.area_built ?? null,
    furnished: row.furnished ?? null,
    vacantSince: status === 'AVAILABLE' && ended.length ? new Date(Math.max(...ended) + 86_400_000) : null,
  };
}

/** Imóveis da empresa (todos, de um proprietário ou um só), com situação, compra e endereço. */
export async function loadProperties(
  { db, companyId, today }: Pick<ToolContext, 'db' | 'companyId' | 'today'>,
  filter: { ownerId?: string; id?: string } = {},
): Promise<PropertyRecord[]> {
  const rows = await db.property.findMany({
    where: {
      company_id: companyId,
      deleted_at: null,
      ...(filter.ownerId ? { owner_id: filter.ownerId } : {}),
      ...(filter.id ? { id: filter.id } : {}),
    },
    select: {
      id: true,
      title: true,
      bedrooms: true,
      bathrooms: true,
      garage_spaces: true,
      area_total: true,
      area_built: true,
      furnished: true,
      owner: { select: { id: true, name: true } },
      values: {
        where: { deleted_at: null },
        orderBy: { created_at: 'desc' },
        take: 1,
        select: { status: true, purchase_date: true, purchase_value: true, market_value: true },
      },
      leases: { where: { deleted_at: null }, select: { status: true, end_date: true } },
      addresses: {
        where: { deleted_at: null },
        orderBy: { created_at: 'asc' },
        take: 1,
        select: { address: { select: { street: true, number: true, district: true, city: true, state: true } } },
      },
    },
    take: MAX_SCAN_ROWS,
  });
  assertScan(rows);
  return rows.map((row) => toPropertyRecord(row, today));
}

export const byTitle = (a: { title: string; id: string }, b: { title: string; id: string }) =>
  a.title.localeCompare(b.title, 'pt-BR') || a.id.localeCompare(b.id);

const STREET_WORDS = new Set([
  'rua', 'r', 'avenida', 'av', 'alameda', 'al', 'travessa', 'tv', 'estrada', 'rodovia', 'rod', 'praca', 'pca', 'largo',
  'numero', 'n', 'no',
]);
const isNumber = (token: string) => /^\d+$/.test(token);

/** Palavras que identificam o imóvel no que a pessoa digitou ("Rua Alemanha, 280" → alemanha, 280). */
export function searchTokens(term: string): string[] {
  const all = tokenize(term);
  const meaningful = all.filter((token) => !STREET_WORDS.has(token) && (token.length >= 3 || isNumber(token)));
  return meaningful.length ? meaningful : all;
}

/** Todas as palavras procuradas estão no texto. Números precisam bater inteiros: "61" não acha "161". */
export function containsTokens(words: string[], tokens: string[]): boolean {
  return tokens.every((token) => (isNumber(token)
    ? words.includes(token)
    : words.some((word) => word.includes(token))));
}

/** Imóveis cujo nome ou endereço contém todas as palavras do termo. */
export function matchProperties(records: PropertyRecord[], term: string): PropertyRecord[] {
  const tokens = searchTokens(term);
  if (!tokens.length) return [];
  return records.filter((record) => containsTokens(record.words, tokens)).sort(byTitle);
}
