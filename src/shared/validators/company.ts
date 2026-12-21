import { z } from 'zod';
import { BRANDING_FIELDS, type BrandingData } from '@/core/entities/company';
import { isSafeBrandingColor } from './branding-color';
import { ValidationError } from '@/core/errors/domain-errors';

/**
 * Validação e seleção de campos do módulo Company.
 * Camada: shared.
 * Origem: `pickBrandingFields` + validações inline do CompanyController.
 */

/**
 * Seleciona apenas os campos de branding conhecidos, descartando `undefined`,
 * strings vazias e arrays vazios — idêntico ao `pickBrandingFields` do backend.
 */
export function pickBrandingFields(body: Record<string, unknown>): BrandingData {
  const data: Record<string, unknown> = {};
  for (const field of BRANDING_FIELDS) {
    const value = body[field];
    if (field.includes('color') && value != null && value !== '' && !isSafeBrandingColor(value)) {
      throw new ValidationError('Cor inválida. Use uma cor hexadecimal, como #123456.');
    }
    if (value !== undefined && value !== '' && (!Array.isArray(value) || value.length > 0)) {
      data[field] = value;
    }
  }
  return data;
}

/** Slug obrigatório (troca de empresa). */
export const switchCompanySchema = z.object({
  slug: z.string().trim().min(1, '"slug" é obrigatório'),
});

const activeOption = z.union([z.boolean(), z.enum(['true', 'false'])])
  .transform(value => value === true || value === 'true');

/** Parâmetros de listagem de empresas. */
export const listCompaniesQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(150).default(150),
  search: z.string().optional().default(''),
  name: z.string().trim().optional(),
  slug: z.string().trim().optional(),
  is_active: z.preprocess(value => {
    if (typeof value !== 'string' || !value.startsWith('[')) return value;
    try { return JSON.parse(value); } catch { return value; }
  }, z.union([activeOption, z.array(activeOption)]).optional()),
  // Aceita boolean real ou a string 'true' (compat com query string).
  includeInactive: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
}).transform(({ is_active, includeInactive, ...rest }) => {
  const choices = Array.isArray(is_active) ? [...new Set(is_active)] : [is_active];
  return {
    ...rest,
    is_active: choices.length === 1 ? choices[0] : undefined,
    includeInactive: includeInactive || choices.length > 1,
  };
});
export type ListCompaniesQuery = z.infer<typeof listCompaniesQuerySchema>;
