import 'server-only';
import { publicUseCases } from '@/infra/factories/public-factory';
import { runWithTenant } from '@/infra/database/tenant-context';
import { parsePublicListParams } from '@/shared/validators/public';
import { NotFoundError } from '@/core/errors/domain-errors';
import { getPublicSiteCompanySlug } from './public-site';
import type {
  PublicAgency,
  PublicOwner,
  PublicPaginated,
  PublicProperty,
  PublicPropertyType,
} from '@/core/entities/public-property';

/**
 * Queries (leitura) da vitrine PÚBLICA (`/public/:companySlug`).
 *
 * Diferente dos demais módulos (que usam `withTenant` com sessão JWT), aqui o
 * tenant é a empresa do site, definida no servidor (`public-site.ts`), e o contexto
 * abre com `runWithTenant(company.id)`. Não há autenticação pública.
 *
 * Camada: server.
 * Origem: PublicController (rotas `/public/:companySlug/*`).
 */

/** Abre o contexto da empresa do site, definida no servidor e nunca pelo navegador. */
async function withPublicSiteCompany<T>(fn: () => Promise<T>): Promise<T> {
  const company = await publicUseCases.getCompanyBySlug.execute(await getPublicSiteCompanySlug());
  if (!company) throw new NotFoundError('Empresa não encontrada');
  return runWithTenant(company.id, fn);
}

export async function getPublicPropertiesData(raw: Record<string, unknown>): Promise<PublicPaginated<PublicProperty>> {
  const params = parsePublicListParams(raw);
  return withPublicSiteCompany(() => publicUseCases.getProperties.execute(params));
}

export async function getPublicPropertyByIdData(id: string): Promise<PublicProperty | null> {
  return withPublicSiteCompany(() => publicUseCases.getPropertyById.execute(id));
}

export async function getPublicOwnersData(
  raw: Record<string, unknown>,
): Promise<PublicPaginated<PublicOwner>> {
  const params = parsePublicListParams(raw, 50);
  return withPublicSiteCompany(() => publicUseCases.getOwners.execute(params));
}

export async function getPublicPropertyTypesData(
  raw: Record<string, unknown>,
): Promise<PublicPaginated<PublicPropertyType>> {
  const params = parsePublicListParams(raw, 50);
  return withPublicSiteCompany(() => publicUseCases.getPropertyTypes.execute(params));
}

export async function getPublicAgenciesData(
  raw: Record<string, unknown>,
): Promise<PublicPaginated<PublicAgency>> {
  const params = parsePublicListParams(raw, 50);
  return withPublicSiteCompany(() => publicUseCases.getAgencies.execute(params));
}
