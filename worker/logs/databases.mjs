/**
 * Bancos com fila de auditoria: o central e o de cada empresa que tem banco
 * próprio (docs/plataforma/bancos-por-empresa). Todos no mesmo servidor.
 * A imagem deste serviço leva só esta pasta, por isso não usa o código do sistema.
 */
export async function queueUrls(central, baseUrl) {
  const { rows: [{ ready }] } = await central.query(`SELECT to_regclass('"CompanyDatabase"') IS NOT NULL AS ready`);
  if (!ready) return [baseUrl];
  const { rows } = await central.query(`SELECT database_name FROM "CompanyDatabase" WHERE status = 'ACTIVE' ORDER BY database_name`);
  return [baseUrl, ...rows.map(({ database_name }) => {
    const url = new URL(baseUrl);
    url.pathname = `/${encodeURIComponent(database_name)}`;
    return url.toString();
  })];
}
