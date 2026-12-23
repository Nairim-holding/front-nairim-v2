import { env } from '@/infra/config/env';
import { recoverCompanyDatabase } from './engine/move.mjs';
import { invalidateRegistry } from './registry';

const RETRY_MS = 30_000;
const lastAttempt = new Map<string, number>();

/**
 * Uma escrita foi recusada porque os dados da empresa estão mudando de banco. Se
 * quem estava movendo morreu no meio, desfaz a cópia e a empresa volta ao
 * normal; se a mudança está em andamento, não interfere.
 */
export function recoverInBackground(companyId: string): void {
  if (Date.now() - (lastAttempt.get(companyId) ?? 0) < RETRY_MS) return;
  lastAttempt.set(companyId, Date.now());
  recoverCompanyDatabase(env.DATABASE_URL, companyId).then(invalidateRegistry, (error: unknown) => {
    console.warn('[company-database] recuperação não executada:', error instanceof Error ? error.message : error);
  });
}
