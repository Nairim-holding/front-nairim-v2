import 'server-only';
import prisma from '@/infra/database/prisma';
import { runWithTenant, tenantStorage } from '@/infra/database/tenant-context';
import { getServerSession, resolveViewAccess, withTenant } from '@/infra/auth/session';
import { storedFormsOf } from '@/infra/storage/file-url';
import { getPublicSiteCompanySlug } from './public-site';

/**
 * Quem pode abrir um arquivo enviado. Só abre o que um registro ATIVO aponta:
 *  - público: identidade visual (tela de login) e as fotos que a vitrine exibe;
 *  - com sessão: arquivos da empresa da sessão, com a permissão de ver o cadastro dono.
 * Qualquer outra key (órfã, excluída, de outra empresa) é negada.
 *
 * Camada: server.
 */
export type FileAccess = 'public' | 'private' | 'unauthenticated' | 'denied';

export async function resolveFileAccess(key: string): Promise<FileAccess> {
  const stored = { in: storedFormsOf(key) };
  if (await isBranding(key, stored) || await isVitrinePhoto(stored)) return 'public';
  if (!(await getServerSession())) return 'unauthenticated';

  return withTenant(async (session) => {
    const canView = await resolveViewAccess(session);

    const documents = await prisma.document.findMany({
      where: { file_path: stored, deleted_at: null },
      select: { property_id: true, lease_id: true, transaction_id: true },
    });
    const allowed = documents.some((document) =>
      (document.property_id && canView('properties'))
      || (document.lease_id && canView('leases'))
      || (document.transaction_id && canView('financial-transactions')));
    if (allowed) return 'private';

    if (canView('repairs') && await prisma.repairMedia.findFirst({ where: { url: stored }, select: { id: true } })) return 'private';

    // A própria foto abre em qualquer empresa em que o usuário esteja trabalhando.
    const own = await tenantStorage.exit(() => prisma.user.findFirst({ where: { id: session.id, photo_url: stored }, select: { id: true } }));
    if (own) return 'private';
    if (canView('users') && await prisma.user.findFirst({ where: { photo_url: stored, deleted_at: null }, select: { id: true } })) return 'private';

    return 'denied';
  });
}

async function isBranding(key: string, stored: { in: string[] }): Promise<boolean> {
  const companyId = /^companies\/([^/]+)\//.exec(key)?.[1];
  if (!companyId) return false;
  return Boolean(await prisma.companyBranding.findFirst({
    where: {
      company_id: companyId,
      OR: [{ logo_url: stored }, { favicon_url: stored }, { logo_sidebar_url: stored }, { logo_dark_url: stored }, { og_image_url: stored }],
    },
    select: { id: true },
  }));
}

/** Mesmo recorte de `PrismaPublicRepository`: imagens ativas dos imóveis disponíveis da empresa do site. */
async function isVitrinePhoto(stored: { in: string[] }): Promise<boolean> {
  const slug = await getPublicSiteCompanySlug().catch(() => null);
  if (!slug) return false;
  const company = await prisma.company.findFirst({ where: { slug, is_active: true, deleted_at: null }, select: { id: true } });
  if (!company) return false;
  return runWithTenant(company.id, async () => {
    const photos = await prisma.document.findMany({
      where: { file_path: stored, type: 'IMAGE', deleted_at: null, property: { deleted_at: null } },
      select: { property: { select: { values: { where: { deleted_at: null }, orderBy: { created_at: 'desc' }, take: 1, select: { status: true } } } } },
    });
    return photos.some(({ property }) => property?.values[0]?.status === 'AVAILABLE');
  });
}
