import 'server-only';

/** Empresa do site público. Definida no servidor: nunca aceite a que o navegador enviar. */
export async function getPublicSiteCompanySlug(): Promise<string> {
  return 'nairim';
}
