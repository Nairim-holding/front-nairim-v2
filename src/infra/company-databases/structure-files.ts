import { env } from '@/infra/config/env';
import { databaseUrl, withClient } from './engine/connection.mjs';
import { loadStructure, migrateCompanyDatabase } from './engine/structure.mjs';

let structure: ReturnType<typeof loadStructure> | undefined;

/** Arquivos de estrutura (prisma/), lidos uma vez por processo. */
export function getStructure() {
  structure ??= loadStructure().catch((error) => { structure = undefined; throw error; });
  return structure;
}

/**
 * Primeiro uso do banco de uma empresa neste processo: aplica as migrations que
 * chegaram com esta versão do sistema. É o que dispensa um passo manual por
 * empresa a cada deploy.
 */
export async function prepareCompanyDatabase(databaseName: string): Promise<void> {
  const files = await getStructure();
  const applied = await withClient(databaseUrl(env.DATABASE_URL, databaseName), (client) => migrateCompanyDatabase(client, files));
  if (applied.length) console.info(`[company-database] ${databaseName}: aplicadas ${applied.join(', ')}.`);
}
