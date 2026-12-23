import { randomUUID } from 'node:crypto';
import type { CompaniesRepository } from '@/core/repositories/companies-repository';
import type { CompanyDatabasesRepository } from '@/core/repositories/company-databases-repository';
import type { BrandingData, CompanyListResult, CompanyWithBranding } from '@/core/entities/company';
import { ValidationError, NotFoundError, ConflictError } from '@/core/errors/domain-errors';

/**
 * Casos de uso de CRUD de Empresa.
 * Camada: core.
 * Origem: api-nairim-v2/src/services/CompanyService.ts + CompanyController.
 */

/** Verifica disponibilidade de slug. Origem: checkSlugAvailability. */
export class CheckSlugAvailabilityUseCase {
  constructor(private readonly companies: CompaniesRepository) {}
  async execute(slugRaw: string): Promise<{ available: boolean }> {
    const slug = String(slugRaw ?? '').toLowerCase().trim();
    if (!slug) throw new ValidationError('Slug é obrigatório');
    const exists = await this.companies.checkSlugExists(slug);
    return { available: !exists };
  }
}

/** Lista empresas paginadas. Origem: listCompanies. */
export class ListCompaniesUseCase {
  constructor(
    private readonly companies: CompaniesRepository,
    private readonly databases: CompanyDatabasesRepository,
  ) {}
  async execute(params: {
    page?: number;
    limit?: number;
    search?: string;
    includeInactive?: boolean;
    name?: string;
    slug?: string;
    is_active?: boolean;
  }): Promise<CompanyListResult> {
    const result = await this.companies.list({
      page: params.page ?? 1,
      limit: params.limit ?? 150,
      search: params.search ?? '',
      includeInactive: params.includeInactive ?? false,
      name: params.name,
      slug: params.slug,
      is_active: params.is_active,
    });
    const data = await Promise.all(result.data.map(async (company) =>
      ({ ...company, has_own_database: await this.databases.hasOwn(company.id) })));
    return { ...result, data };
  }
}

/** Busca empresa por ID (com branding). Origem: getCompanyById. */
export class GetCompanyByIdUseCase {
  constructor(
    private readonly companies: CompaniesRepository,
    private readonly databases: CompanyDatabasesRepository,
  ) {}
  async execute(id: string): Promise<CompanyWithBranding> {
    const company = await this.companies.findByIdWithBranding(id);
    if (!company) throw new NotFoundError('Empresa não encontrada');
    return { ...company, has_own_database: await this.databases.hasOwn(id) };
  }
}

/**
 * Cria empresa, já com o banco de dados próprio. Origem: createCompany.
 *
 * O banco vem antes do cadastro: se um dos dois falhar, não sobra nem empresa
 * sem banco, nem banco sem empresa.
 */
export class CreateCompanyUseCase {
  constructor(
    private readonly companies: CompaniesRepository,
    private readonly databases: CompanyDatabasesRepository,
  ) {}
  async execute(data: { name?: string; slug?: string; db_quota_mb?: number | null } & BrandingData): Promise<CompanyWithBranding> {
    const { name, slug: slugRaw, db_quota_mb, ...branding } = data;
    if (!name || !slugRaw) throw new ValidationError('name e slug são obrigatórios');

    const slug = String(slugRaw).toLowerCase().trim();
    if (await this.companies.checkSlugExists(slug)) {
      throw new ConflictError('Já existe uma empresa com este slug');
    }
    const id = randomUUID();
    const database_name = await this.databases.create({ id, slug });
    try {
      return await this.companies.create({ id, name, slug, db_quota_mb, database_name, ...branding });
    } catch (error) {
      if (database_name) await this.databases.discard(database_name);
      throw error;
    }
  }
}

/** Atualiza empresa. Origem: updateCompany. */
export class UpdateCompanyUseCase {
  constructor(private readonly companies: CompaniesRepository) {}
  async execute(id: string, data: { name?: string; slug?: string; is_active?: boolean; db_quota_mb?: number | null } & BrandingData): Promise<CompanyWithBranding> {
    const existing = await this.companies.findByIdWithBranding(id);
    if (!existing) throw new NotFoundError('Empresa não encontrada');

    const { slug: slugRaw, ...rest } = data;
    const slug = slugRaw ? String(slugRaw).toLowerCase().trim() : undefined;

    if (slug && slug !== existing.slug && (await this.companies.slugExistsExcept(slug, id))) {
      throw new ConflictError('Já existe uma empresa com este slug');
    }
    return this.companies.update(id, { ...rest, ...(slug ? { slug } : {}) });
  }
}

/** Desativa (soft-delete) empresa. Origem: deleteCompany. */
export class DeleteCompanyUseCase {
  constructor(private readonly companies: CompaniesRepository) {}
  async execute(id: string): Promise<void> {
    const existing = await this.companies.findByIdWithBranding(id);
    if (!existing) throw new NotFoundError('Empresa não encontrada');
    await this.companies.softDelete(id);
  }
}

/** Reativa empresa. Origem: restoreCompany. */
export class RestoreCompanyUseCase {
  constructor(private readonly companies: CompaniesRepository) {}
  async execute(id: string): Promise<CompanyWithBranding> {
    return this.companies.restore(id);
  }
}
