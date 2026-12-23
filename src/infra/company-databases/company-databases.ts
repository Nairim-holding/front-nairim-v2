import { env } from '@/infra/config/env';
import type { CompanyDatabasesRepository } from '@/core/repositories/company-databases-repository';
import { ConflictError, UnavailableError } from '@/core/errors/domain-errors';
import { readRegistry } from './engine/connection.mjs';
import { CompanyDatabaseError, moveToOwnDatabase } from './engine/move.mjs';
import { createCompanyDatabase, dropCompanyDatabase } from './engine/structure.mjs';
import { invalidateRegistry, locateCompanyDatabase } from './registry';
import { getStructure } from './structure-files';

/**
 * Criação e mudança de bancos de empresa a partir do sistema. Pelo terminal, o
 * mesmo motor é usado por scripts/company-databases.mjs.
 *
 * Camada: infra.
 */

export const companyDatabases: CompanyDatabasesRepository = {
  async create(company) {
    if (!env.COMPANY_DATABASES_ENABLED || !(await readRegistry(env.DATABASE_URL))) return null;
    try {
      return await createCompanyDatabase(env.DATABASE_URL, company, await getStructure());
    } catch (error) {
      console.error('[company-database] falha ao criar o banco da empresa:', error);
      throw new UnavailableError('Não foi possível criar o banco de dados da empresa. Nada foi cadastrado. Tente de novo em instantes.');
    }
  },

  async discard(databaseName) {
    try {
      // Registrado = a empresa foi gravada e só a resposta se perdeu: o banco já é dela.
      if ((await readRegistry(env.DATABASE_URL))?.some((row) => row.database_name === databaseName)) return;
      await dropCompanyDatabase(env.DATABASE_URL, databaseName);
    } catch (error) {
      console.error(`[company-database] o banco ${databaseName} ficou sem empresa e não pôde ser apagado:`, error);
    }
  },

  async hasOwn(companyId) {
    return (await locateCompanyDatabase(companyId)) !== null;
  },

  async move(companyId) {
    if (!(await readRegistry(env.DATABASE_URL))) throw new ConflictError('Os bancos por empresa ainda não foram instalados neste sistema.');
    try {
      const { databaseName, total, warnings } = await moveToOwnDatabase({ baseUrl: env.DATABASE_URL, companyId, structure: await getStructure() });
      return { database_name: databaseName, records: total, warnings };
    } catch (error) {
      // A falha não muda nada para a empresa: ela segue no banco central.
      if (error instanceof CompanyDatabaseError) throw new ConflictError(error.message);
      throw error;
    } finally {
      invalidateRegistry();
    }
  },
};
