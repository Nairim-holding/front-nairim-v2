import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withClient } from '@/infra/company-databases/engine/connection.mjs';
import { moveToOwnDatabase } from '@/infra/company-databases/engine/move.mjs';
import { loadStructure } from '@/infra/company-databases/engine/structure.mjs';
import { TEST_SERVER_URL, addCompany, createCentralDatabase } from '@/infra/company-databases/__tests__/lab';

const state = vi.hoisted(() => ({
  token: '',
  opened: [] as { key: string; range?: string }[],
  contentType: 'application/pdf',
  env: {
    DATABASE_URL: '', NODE_ENV: 'test', COMPANY_DATABASES_ENABLED: true, COMPANY_DATABASE_POOL_MAX: 3,
    JWT_SECRET: 'segredo-de-teste', JWT_EXPIRES_IN: '8h', DEFAULT_DB_QUOTA_MB: 10,
    MINIO_PUBLIC_URL: 'https://cdn.teste', MINIO_BUCKET: 'imagens',
  },
}));
vi.mock('@/infra/config/env', () => ({ env: state.env }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (name === 'authToken' && state.token ? { value: state.token } : undefined) }),
  headers: async () => new Headers({ 'x-real-ip': '10.0.0.1' }),
}));
vi.mock('@/infra/storage/minio-storage', () => ({
  minioStorage: {
    open: async (key: string, range?: string) => {
      state.opened.push({ key, range });
      return {
        ContentType: state.contentType, ContentDisposition: 'inline; filename="a"', ContentLength: 4,
        ContentRange: range ? 'bytes 0-3/9' : undefined,
        Body: { transformToWebStream: () => new Response('abcd').body },
      };
    },
  },
}));

const CDN = 'https://cdn.teste/imagens/';

/** Arquivos enviados: quem abre o quê, com o sistema de verdade sobre o PostgreSQL. */
describe.skipIf(!TEST_SERVER_URL)('acesso aos arquivos enviados', { timeout: 60_000 }, () => {
  let central: Awaited<ReturnType<typeof createCentralDatabase>>;
  let prisma: typeof import('@/infra/database/prisma').default;
  let GET: (request: Request) => Promise<Response>;

  const signIn = async (user: string, company: string) => {
    const { jwtService } = await import('@/infra/auth/jwt-service');
    state.token = jwtService.sign({ id: user, name: user, email: `${user}@teste.local`, role: 'DEFAULT', company_id: company });
  };
  const open = async (key: string, headers?: HeadersInit) =>
    GET(new Request(`https://sistema.teste/api/files/${key.split('/').map(encodeURIComponent).join('/')}`, { headers }));
  const status = async (key: string) => (await open(key)).status;

  beforeAll(async () => {
    central = await createCentralDatabase();
    state.env.DATABASE_URL = central.url;
    await withClient(central.url, async (client) => {
      await addCompany(client, 'nairim', [{ id: 'ana' }, { id: 'semgrupo', role: 'DEFAULT' }, { id: 'corretor', role: 'DEFAULT' }]);
      await addCompany(client, 'beta', [{ id: 'bia' }]);
      await client.query(`INSERT INTO "UserGroup" (id, company_id, description, updated_at) VALUES ('g', 'nairim', 'Corretores', now())`);
      await client.query(`INSERT INTO "UserGroupPermission" (id, company_id, user_group_id, resource, can_view, updated_at) VALUES ('gp', 'nairim', 'g', 'properties', true, now())`);
      await client.query(`UPDATE "User" SET user_group_id = 'g' WHERE id = 'corretor'`);
      await client.query(`UPDATE "User" SET photo_url = $1 WHERE id = 'corretor'`, [`${CDN}users/corretor/photo/eu.png`]);
      await client.query(`INSERT INTO "CompanyBranding" (id, company_id, logo_url, updated_at) VALUES ('b', 'beta', $1, now())`, [`${CDN}companies/beta/logo.svg`]);
      for (const company of ['nairim', 'beta']) {
        await client.query(`INSERT INTO "PropertyType" (id, company_id, description, updated_at) VALUES ($1 || '-tipo', $1, 'Casa', now())`, [company]);
        await client.query(`INSERT INTO "Owner" (id, company_id, name, internal_code, updated_at) VALUES ($1 || '-dono', $1, 'Dono', $1, now())`, [company]);
        for (const [id, deleted] of [['ativo', null], ['alugado', null], ['excluido', new Date()]]) {
          await client.query(`INSERT INTO "Property" (id, company_id, title, type_id, owner_id, bedrooms, bathrooms, half_bathrooms, garage_spaces, area_total, area_built, frontage, furnished, floor_number, tax_registration, deleted_at, updated_at)
            VALUES ($1 || '-' || $2, $1, 'Casa', $1 || '-tipo', $1 || '-dono', 1, 1, 0, 0, 1, 1, 1, false, 0, $1 || $2, $3, now())`, [company, id, deleted]);
        }
        // Alugado: já esteve disponível, mas o valor mais recente diz que não está mais.
        for (const [property, status, day] of [['ativo', 'AVAILABLE', 1], ['excluido', 'AVAILABLE', 1], ['alugado', 'AVAILABLE', 1], ['alugado', 'OCCUPIED', 2]]) {
          await client.query(`INSERT INTO "PropertyValue" (id, property_id, condo_fee, property_tax, status, created_at, updated_at)
            VALUES (gen_random_uuid()::text, $1 || '-' || $2, 0, 0, $3::"PropertyStatus", make_date(2026, 1, $4::int), now())`, [company, property, status, day]);
        }
        await client.query(`UPDATE "Property" SET notes = 'chave com o vizinho', registration_number = 'M-1' WHERE company_id = $1`, [company]);
        const add = (id: string, property: string, type: string, file: string, deleted: Date | null = null) => client.query(
          `INSERT INTO "Document" (id, company_id, property_id, file_path, file_type, type, deleted_at, updated_at) VALUES ($1 || $2, $1, $1 || '-' || $3, $4, 'x', $5::"DocumentType", $6, now())`,
          [company, id, property, CDN + file, type, deleted]);
        await add('foto', 'ativo', 'IMAGE', `properties/${company}/foto.avif`);
        await add('fotoalugado', 'alugado', 'IMAGE', `properties/${company}/alugado.avif`);
        await add('escritura', 'ativo', 'TITLE_DEED', `properties/${company}/Escritura nº 5 #1 100%.pdf`);
        await add('apagada', 'ativo', 'IMAGE', `properties/${company}/apagada.avif`, new Date());
        await add('deexcluido', 'excluido', 'IMAGE', `properties/${company}/excluido.avif`);
      }
    });
    // A Nairim já tem banco próprio; a Beta ainda está no central.
    await moveToOwnDatabase({ baseUrl: central.url, companyId: 'nairim', structure: await loadStructure() });
    ({ default: prisma } = await import('@/infra/database/prisma'));
    ({ GET } = await import('@/app/api/files/[...key]/route'));
  }, 120_000);
  afterAll(async () => { await prisma?.$disconnect(); await central?.drop(); }, 60_000);
  beforeEach(() => { state.token = ''; state.opened = []; state.contentType = 'application/pdf'; });

  const DEED = 'properties/nairim/Escritura nº 5 #1 100%.pdf';

  it('sem login só abre a foto da vitrine e a identidade visual', async () => {
    expect(await status('properties/nairim/foto.avif')).toBe(200);
    expect(await status('companies/beta/logo.svg')).toBe(200);
    state.opened = [];
    for (const key of [DEED, 'properties/beta/foto.avif', 'properties/nairim/apagada.avif', 'properties/nairim/excluido.avif', 'properties/nairim/alugado.avif',
      'companies/beta/outro.svg', 'users/corretor/photo/eu.png', 'nao/existe.pdf']) {
      expect(await status(key), key).toBe(401);
    }
    expect(state.opened).toEqual([]);
  });

  it('a vitrine entrega só imóveis disponíveis da empresa do site, sem dados internos', async () => {
    const { getPublicPropertiesAction, getPublicPropertyByIdAction } = await import('@/server/actions/public');
    const list = await getPublicPropertiesAction({ company_id: 'beta', slug: 'beta', status: 'OCCUPIED' });
    expect(list.ok && [list.data.items.map(({ id }) => id), list.data.meta.total]).toEqual([['nairim-ativo'], 1]);
    // Chamada como a versão antiga: a empresa enviada pelo navegador não vale nada.
    const forged = await (getPublicPropertiesAction as (...args: unknown[]) => ReturnType<typeof getPublicPropertiesAction>)('beta', {});
    expect(forged.ok && forged.data.items.filter(({ id }) => !id.startsWith('nairim-'))).toEqual([]);
    expect(JSON.stringify(list)).not.toMatch(/vizinho|M-1/);

    const byId = async (id: string) => { const result = await getPublicPropertyByIdAction(id); return result.ok ? result.data?.id ?? null : result.error; };
    expect([await byId('nairim-ativo'), await byId('nairim-alugado'), await byId('nairim-excluido'), await byId('beta-ativo')])
      .toEqual(['nairim-ativo', null, null, null]);
  });

  it('em Alugar e Comprar só aparece imóvel com o valor correspondente, e o total acompanha', async () => {
    const { runWithTenant } = await import('@/infra/database/tenant-context');
    const { getPublicPropertiesAction } = await import('@/server/actions/public');
    const total = async (raw: Record<string, unknown>) => { const result = await getPublicPropertiesAction(raw); return result.ok ? [result.data.items.length, result.data.meta.total] : result.error; };
    const setRent = (rental_value: number) => runWithTenant('nairim', () => prisma.propertyValue.updateMany({ where: { property_id: 'nairim-ativo' }, data: { rental_value } }));

    expect(await total({ transaction_type: 'rent' })).toEqual([0, 0]);
    await setRent(0);
    expect(await total({ transaction_type: 'rent' })).toEqual([0, 0]);
    await setRent(1500);
    expect(await total({ transaction_type: 'rent', type_id: 'nairim-tipo' })).toEqual([1, 1]);
    expect(await total({ transaction_type: 'rent', type_id: 'outro' })).toEqual([0, 0]);
    expect(await total({ transaction_type: 'sale' })).toEqual([0, 0]);
  });

  it('token adulterado ou de usuário removido vale como sem login', async () => {
    state.token = 'x.y.z';
    expect(await status(DEED)).toBe(401);
    await signIn('fantasma', 'nairim');
    expect(await status(DEED)).toBe(401);
  });

  it('empresa abre os próprios arquivos e nunca os de outra', async () => {
    await signIn('ana', 'nairim');
    const response = await open(DEED);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('abcd');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(state.opened).toEqual([{ key: DEED, range: undefined }]);
    expect(await status('properties/beta/foto.avif')).toBe(404);
    expect(await status('properties/nairim/apagada.avif')).toBe(404);

    await signIn('bia', 'beta');
    expect(await status(DEED)).toBe(404);
    expect(await status('properties/beta/foto.avif')).toBe(200);

    // Sessão apontando para empresa a que o usuário não tem acesso.
    await signIn('bia', 'nairim');
    expect(await status(DEED)).toBe(401);
  });

  it('dentro da empresa, exige a permissão de ver o cadastro dono', async () => {
    await signIn('semgrupo', 'nairim');
    expect(await status(DEED)).toBe(404);
    expect(await status('users/corretor/photo/eu.png')).toBe(404);
    await signIn('corretor', 'nairim');
    expect(await status(DEED)).toBe(200);
    expect(await status('users/corretor/photo/eu.png')).toBe(200);
  });

  it('repassa trecho de vídeo e não deixa HTML ou SVG executar', async () => {
    const video = await open('properties/nairim/foto.avif', { range: 'bytes=0-3' });
    expect([video.status, video.headers.get('content-range'), state.opened[0].range]).toEqual([206, 'bytes 0-3/9', 'bytes=0-3']);
    state.contentType = 'image/svg+xml';
    expect((await open('companies/beta/logo.svg')).headers.get('content-security-policy')).toContain('sandbox');
    state.contentType = 'text/html';
    const html = await open('properties/nairim/foto.avif');
    expect([html.headers.get('content-disposition'), html.headers.get('x-content-type-options')]).toEqual(['attachment', 'nosniff']);
  });

  it('as leituras entregam o endereço da rota, também em relações, e o banco guarda o original', async () => {
    const { runWithTenant } = await import('@/infra/database/tenant-context');
    const { keyFromFileUrl } = await import('@/infra/storage/file-url');
    const property = await runWithTenant('nairim', () => prisma.property.findFirst({
      where: { id: 'nairim-ativo' }, include: { documents: { where: { type: 'TITLE_DEED' } } },
    }));
    const path = property!.documents[0].file_path;
    expect(path).toBe('/api/files/properties/nairim/Escritura%20n%C2%BA%205%20%231%20100%25.pdf');
    expect(keyFromFileUrl(path)).toBe(DEED);
    expect((await prisma.companyBranding.findFirst({ where: { company_id: 'beta' }, select: { logo_url: true, favicon_url: true } })))
      .toEqual({ logo_url: '/api/files/companies/beta/logo.svg', favicon_url: null });
    // Gravar de volta o endereço da rota (edição de cadastro) continua abrindo.
    await prisma.user.update({ where: { id: 'corretor' }, data: { photo_url: '/api/files/users/corretor/photo/eu.png' } });
    await signIn('corretor', 'nairim');
    expect(await status('users/corretor/photo/eu.png')).toBe(200);
  });
});
