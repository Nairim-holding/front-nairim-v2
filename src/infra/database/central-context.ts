import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Models que existem só no banco central, para todas as empresas: quem pode
 * entrar, em quais empresas e com qual marca. O resto fica no banco da empresa.
 */
export const CENTRAL_MODELS: ReadonlySet<string> = new Set([
  'Company', 'CompanyBranding', 'CompanyDatabase', 'User', 'UserGroup', 'UserGroupPermission', 'UserAccessSchedule',
  'WhatsappConnection', 'PublicSiteSettings',
]);

/**
 * Força o banco central dentro de `fn`, mesmo que a empresa do contexto tenha
 * banco próprio. Necessário só para `$transaction` e SQL direto sobre os models
 * acima: nos demais casos o roteador já escolhe o banco pelo model.
 *
 * Guardado em `globalThis` pelo mesmo motivo de `tenant-context.ts` (HMR).
 */
const globalCentral = globalThis as unknown as { centralDatabaseStorage?: AsyncLocalStorage<boolean> };
const storage = globalCentral.centralDatabaseStorage ??= new AsyncLocalStorage<boolean>();

export const isCentralDatabaseForced = () => storage.getStore() === true;
export const runOnCentralDatabase = <T>(fn: () => T): T => storage.run(true, fn);
/** Volta ao banco da empresa dentro de um `runOnCentralDatabase`. */
export const runOnCompanyDatabase = <T>(fn: () => T): T => storage.run(false, fn);
