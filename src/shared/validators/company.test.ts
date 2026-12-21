import { describe, expect, it } from 'vitest';
import { listCompaniesQuerySchema } from './company';

describe('filtros de empresas', () => {
  it('normaliza as opções do modal e inclui inativas quando ambas são marcadas', () => {
    expect(listCompaniesQuerySchema.parse({ is_active: '["false"]' })).toMatchObject({ is_active: false });
    expect(listCompaniesQuerySchema.parse({ is_active: '["true","false"]' })).toMatchObject({
      is_active: undefined, includeInactive: true,
    });
  });

  it('mantém nome, slug e status na validação da listagem', () => {
    expect(listCompaniesQuerySchema.parse({
      name: 'Nairim',
      slug: 'nairim',
      is_active: 'false',
    })).toMatchObject({
      name: 'Nairim',
      slug: 'nairim',
      is_active: false,
    });
  });
});
