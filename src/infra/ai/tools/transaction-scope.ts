/**
 * Recorte dos lançamentos pelo que a pessoa cita: imóvel, centro de custo,
 * proprietário ou inquilino.
 *
 * O lançamento não tem `property_id`: o vínculo é o centro (o de receita e o de
 * custo do cadastro do imóvel) e, nas parcelas, o contrato. Quem pergunta chama
 * o centro pelo endereço ("Rua Tal, 323"), então um centro livre com o nome do
 * imóvel também conta, e um nome de centro que não existe é procurado entre os
 * imóveis.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { centerBaseName } from '@/core/entities/center-summary';
import { matchReportLease } from '@/core/entities/lease-report-matching';
import type { Prisma } from '@/generated/prisma/client';
import { classifyLeaseReportTransaction } from '@/infra/repositories/prisma-lease-reports-repository';
import { containsTokens, loadProperties, matchProperties, searchTokens, type PropertyRecord } from './property-data';
import {
  assertScan, idFromRef, MAX_SCAN_ROWS, nullable, refArg, STRING, ToolInputError, type ToolContext,
} from './shared';

/** Iguais em todas as consultas financeiras: quem pergunta fala em imóvel, centro, inquilino ou dono. */
export const SCOPE_PARAMETERS = {
  imovel_ref: nullable(STRING, 'Só os lançamentos deste imóvel (referência como IMV-4): use para "quanto gastei no imóvel X"'),
  centro: nullable(STRING, 'Só os lançamentos deste centro de custo ou de receita: o nome como a pessoa disse, ex.: "Rua Alemanha, 280"'),
  proprietario_ref: nullable(STRING, 'Só os imóveis deste proprietário (PRO-1): "quanto gastei nos imóveis do X"'),
  inquilino_ref: nullable(STRING, 'Só o que é das locações deste inquilino (INQ-1): "quanto o X já me pagou", "o que o X deve"'),
};
export const scopeSchema = {
  imovel_ref: refArg,
  centro: z.string().trim().min(2).max(120).nullish(),
  proprietario_ref: refArg,
  inquilino_ref: refArg,
};

/** Recortes somados com "E" (o de categoria e o de imóvel usam "OU" por dentro). */
export const allOf = (...conditions: (Prisma.TransactionWhereInput | undefined)[]): Prisma.TransactionWhereInput => ({
  AND: conditions.filter((condition): condition is Prisma.TransactionWhereInput => !!condition),
});

export interface TransactionScope {
  where: Prisma.TransactionWhereInput;
  /** Trecho do rótulo da fonte; vai ao modelo, então não leva nomes. */
  label: string;
  /** Vai ao modelo: o que entrou no recorte. */
  data: Record<string, unknown>;
}

/** Nada a consultar: o motivo vai ao modelo. */
export interface EmptyScope {
  missing: string;
  label: string;
}

type ScopeArgs = { imovel_ref?: string | null; centro?: string | null; proprietario_ref?: string | null; inquilino_ref?: string | null };

const REF = /^\[?([A-Z]{3}-\d+)\]?$/;
const SHARED_WARNING = 'O centro de custo cadastrado no imóvel é usado também por outros imóveis e ficou fora da soma; pergunte pelo nome do centro para ver o total dele.';

interface Center { id: string; name: string; deleted_at: Date | null }
interface Links { id: string; owner_id: string; center_id: string | null; debit_center_id: string | null }

const words = (center: Center) => searchTokens(centerBaseName(center.name));

/** Centro com o nome ou o endereço do imóvel: precisa de rua e número, para "Jardim" não casar com o bairro todo. */
function namesProperty(center: Center, property: PropertyRecord): boolean {
  const tokens = words(center);
  const isTitle = tokens.join(' ') === searchTokens(property.title).join(' ');
  const hasAddress = tokens.some((token) => /^\d+$/.test(token)) && tokens.some((token) => !/^\d+$/.test(token));
  return tokens.length > 0 && (isTitle || (hasAddress && containsTokens(property.words, tokens)));
}

async function loadLinks({ db, companyId }: ToolContext) {
  const [centers, links] = await Promise.all([
    db.center.findMany({ where: { company_id: companyId }, select: { id: true, name: true, deleted_at: true } }) as Promise<Center[]>,
    db.property.findMany({
      where: { company_id: companyId, deleted_at: null },
      select: { id: true, owner_id: true, center_id: true, debit_center_id: true },
    }) as Promise<Links[]>,
  ]);
  return { centers, live: centers.filter((center) => !center.deleted_at), links };
}

/**
 * Centros que pertencem só a este conjunto de imóveis: os do cadastro e os que
 * levam o nome de um deles. Um centro usado também fora do conjunto não entra.
 */
function centersOf(ids: Set<string>, properties: PropertyRecord[], live: Center[], links: Links[]) {
  const usedOutside = new Set(links.filter((row) => !ids.has(row.id)).flatMap((row) => [row.center_id, row.debit_center_id]));
  const linked = links.filter((row) => ids.has(row.id)).flatMap((row) => [row.center_id, row.debit_center_id])
    .filter((id): id is string => !!id);
  const own = new Set(linked.filter((id) => !usedOutside.has(id)));
  for (const center of live) {
    if (!usedOutside.has(center.id) && properties.some((property) => namesProperty(center, property))) own.add(center.id);
  }
  return { centerIds: own, shared: linked.some((id) => usedOutside.has(id)) };
}

/** De qual imóvel é cada centro, para agrupar os lançamentos por imóvel. */
export async function propertyByCenter(context: ToolContext): Promise<Map<string, { id: string; title: string }>> {
  const [{ live, links }, properties] = await Promise.all([loadLinks(context), loadProperties(context)]);
  const owners = new Map<string, Set<string>>();
  for (const row of links) {
    for (const id of [row.center_id, row.debit_center_id]) {
      if (id) owners.set(id, (owners.get(id) ?? new Set()).add(row.id));
    }
  }
  const byId = new Map(properties.map((property) => [property.id, property]));
  const result = new Map<string, { id: string; title: string }>();
  for (const [centerId, ids] of owners) {
    const property = ids.size === 1 ? byId.get([...ids][0]) : undefined;
    if (property) result.set(centerId, { id: property.id, title: property.title });
  }
  for (const center of live) {
    if (owners.has(center.id)) continue;
    const named = properties.filter((property) => namesProperty(center, property));
    if (named.length === 1) result.set(center.id, { id: named[0].id, title: named[0].title });
  }
  return result;
}

/**
 * Lançamentos das locações que interessam: os ligados ao contrato e os aluguéis
 * antigos sem vínculo gravado, reconhecidos como nos Relatórios. Null = nenhuma.
 */
async function leaseCondition(
  wanted: (lease: { property_id: string; tenant_id: string }) => boolean,
  { db, companyId }: ToolContext,
): Promise<Prisma.TransactionWhereInput | null> {
  // Todos os contratos: o reconhecimento pela descrição só vale quando não há dúvida entre eles.
  const leases = await db.lease.findMany({
    where: { company_id: companyId, deleted_at: null },
    select: {
      id: true, property_id: true, tenant_id: true, contract_number: true, start_date: true, end_date: true, canceled_at: true,
      property: { select: { title: true } },
    },
    take: MAX_SCAN_ROWS,
  });
  assertScan(leases);
  const own = new Set(leases.filter(wanted).map((lease) => lease.id));
  if (!own.size) return null;
  const unlinked = await db.transaction.findMany({
    where: { company_id: companyId, deleted_at: null, lease_id: null, category: { type: 'INCOME' } },
    select: {
      id: true, amount: true, description: true, event_date: true, is_cancellation_charge: true, lease_id: true,
      category: { select: { type: true } }, subcategory: { select: { name: true } },
    },
    take: MAX_SCAN_ROWS,
  });
  assertScan(unlinked);
  const legacy = unlinked
    .filter((row) => classifyLeaseReportTransaction(row) === 'rent' && own.has(matchReportLease(row.description, row.event_date, leases)?.id ?? ''))
    .map((row) => row.id);
  return { OR: [{ lease_id: { in: [...own] } }, ...(legacy.length ? [{ id: { in: legacy } }] : [])] };
}

export async function resolveScope(args: ScopeArgs, context: ToolContext): Promise<TransactionScope | EmptyScope | null> {
  const { db, companyId, refs } = context;
  let propertyId = idFromRef(refs, args.imovel_ref, 'property');
  const ownerId = idFromRef(refs, args.proprietario_ref, 'owner');
  const tenantId = idFromRef(refs, args.inquilino_ref, 'tenant');
  let term = args.centro?.trim() || null;
  let centerId: string | undefined;

  // A troca de nomes por referência pode entregar o centro já como [IMV-n] ou [CEN-n].
  const ref = term ? REF.exec(term)?.[1] : undefined;
  if (ref) {
    const entry = refs.resolve(ref);
    if (entry?.entityType === 'center') centerId = entry.entityId;
    else if (entry?.entityType === 'property') propertyId ??= entry.entityId;
    else throw new ToolInputError(`Referência ${ref} desconhecida. Use buscar_cadastro ou passe o nome do centro.`);
    term = null;
  }
  if (!propertyId && !ownerId && !tenantId && !term && !centerId) return null;

  const { centers, live, links } = await loadLinks(context);
  const centerIds = new Set<string>(centerId ? [centerId] : []);
  const parts: string[] = centerId ? ['do centro indicado'] : [];

  if (term) {
    const tokens = searchTokens(term);
    const named = tokens.length ? live.filter((center) => containsTokens(words(center), tokens)) : [];
    named.forEach((center) => centerIds.add(center.id));
    if (named.length) parts.push('do centro informado');
    else if (!propertyId) {
      // Não há centro com esse nome: pode ser o endereço de um imóvel.
      const found = matchProperties(await loadProperties(context), term);
      if (found.length !== 1) {
        return {
          label: 'do centro informado',
          missing: found.length
            ? 'Não há centro de custo com esse nome e mais de um imóvel combina com ele. Use buscar_cadastro e confirme qual é.'
            : 'Não há centro de custo nem imóvel com esse nome.',
        };
      }
      propertyId = found[0].id;
    }
  }

  let rented: Prisma.TransactionWhereInput | null = null;
  let shared = false;
  let ofProperties = false;
  if (propertyId || ownerId) {
    const properties = await loadProperties(context, propertyId ? { id: propertyId } : { ownerId });
    const label = propertyId ? 'do imóvel indicado' : 'dos imóveis do proprietário indicado';
    if (!properties.length) return { label, missing: 'Nenhum imóvel encontrado no cadastro para esse recorte.' };
    parts.push(label);
    ofProperties = true;

    const ids = new Set(properties.map((property) => property.id));
    const own = centersOf(ids, properties, live, links);
    own.centerIds.forEach((id) => centerIds.add(id));
    shared = own.shared;
    rented = await leaseCondition((lease) => ids.has(lease.property_id), context);
  }

  const place: Prisma.TransactionWhereInput | undefined = centerIds.size || rented ? {
    OR: [
      ...(centerIds.size ? [{ center_id: { in: [...centerIds] } }] : []),
      ...(rented ? [rented] : []),
    ],
  } : undefined;
  if (parts.length && !place) {
    return { label: parts.join(' e '), missing: shared ? SHARED_WARNING : 'O imóvel não tem centro de custo vinculado nem contrato; não há como ligar lançamentos a ele.' };
  }

  let tenant: Prisma.TransactionWhereInput | undefined;
  if (tenantId) {
    parts.push('das locações do inquilino indicado');
    const condition = await leaseCondition((lease) => lease.tenant_id === tenantId, context);
    if (!condition) return { label: parts.join(' e '), missing: 'Esse inquilino não tem locação cadastrada.' };
    tenant = condition;
  }

  const label = parts.join(' e ');
  const nameOf = new Map(centers.map((center) => [center.id, center.name]));
  return {
    label,
    where: allOf(place, tenant),
    data: {
      recorte: `Lançamentos ${label}${ofProperties ? ' (centros de custo e receita e parcelas dos contratos)' : ''}`,
      ...(centerIds.size ? { centros_considerados: [...centerIds].slice(0, 30).map((id) => refs.tag('center', id, nameOf.get(id) ?? '')) } : {}),
      ...(shared ? { aviso: SHARED_WARNING } : {}),
    },
  };
}
