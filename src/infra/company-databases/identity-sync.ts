import { env } from '@/infra/config/env';
import { getAuditActor } from '@/infra/database/audit-context';
import { databaseUrl, withClient } from './engine/connection.mjs';
import { syncIdentity } from './engine/identity.mjs';

/**
 * Antes da primeira escrita no banco de uma empresa (e depois de qualquer
 * mudança em empresa ou usuário), leva para lá as cópias mínimas que as chaves
 * estrangeiras e a auditoria precisam. No uso normal é só uma consulta em
 * memória.
 */
interface SyncState {
  version: number;
  synced: Map<string, { version: number; users: Set<string> }>;
  running: Map<string, Promise<void>>;
}
const globalForSync = globalThis as unknown as { companyIdentitySync?: SyncState };
const state: SyncState = globalForSync.companyIdentitySync ??= { version: 0, synced: new Map(), running: new Map() };

export function markIdentityChanged(): void {
  state.version += 1;
}

async function sync(companyId: string, databaseName: string, actorId: string | undefined): Promise<void> {
  const version = state.version;
  const users = await withClient(env.DATABASE_URL, (central) => withClient(databaseUrl(env.DATABASE_URL, databaseName), (company) =>
    syncIdentity(central, company, companyId, { userIds: actorId ? [actorId] : [] })));
  state.synced.set(databaseName, { version, users: new Set(actorId ? [...users, actorId] : users) });
}

export async function ensureIdentity(companyId: string, databaseName: string): Promise<void> {
  const actorId = getAuditActor()?.id;
  for (;;) {
    const known = state.synced.get(databaseName);
    if (known && known.version === state.version && (!actorId || known.users.has(actorId))) return;
    let running = state.running.get(databaseName);
    if (!running) {
      running = sync(companyId, databaseName, actorId).finally(() => state.running.delete(databaseName));
      state.running.set(databaseName, running);
    }
    await running;
  }
}
