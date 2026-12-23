import type { ExtendedPrisma } from '@/infra/database/prisma';

/**
 * Um PrismaClient por banco de empresa, aberto no primeiro uso.
 *
 * Precisa ser um client por banco: o Prisma junta `findUnique` simultâneos numa
 * consulta só, então um client compartilhado misturaria empresas. Os pools são
 * pequenos e soltam as conexões paradas; os clients menos usados são fechados.
 */
const MAX_OPEN = 30;

interface Entry {
  client: ExtendedPrisma;
  ready: Promise<void>;
  inUse: number;
  lastUsed: number;
}

export interface CompanyClients {
  use<T>(databaseName: string, work: (client: ExtendedPrisma) => Promise<T>): Promise<T>;
  close(databaseName: string): Promise<void>;
  closeAll(): Promise<void>;
}

export function createCompanyClients(options: {
  create: (databaseName: string) => ExtendedPrisma;
  /** Roda uma vez por banco neste processo, antes do primeiro uso (migrations pendentes). */
  prepare?: (databaseName: string) => Promise<void>;
}): CompanyClients {
  const entries = new Map<string, Entry>();
  let clock = 0;

  const disconnect = (client: ExtendedPrisma) => client.$disconnect().catch((error: unknown) => {
    console.error('[company-database] falha ao fechar conexões:', error);
  });

  function closeLeastUsed() {
    if (entries.size <= MAX_OPEN) return;
    const idle = [...entries].filter(([, entry]) => entry.inUse === 0).sort(([, a], [, b]) => a.lastUsed - b.lastUsed);
    for (const [name, entry] of idle.slice(0, entries.size - MAX_OPEN)) {
      entries.delete(name);
      void disconnect(entry.client);
    }
  }

  function open(databaseName: string): Entry {
    const existing = entries.get(databaseName);
    if (existing) return existing;
    const entry: Entry = {
      client: options.create(databaseName), inUse: 0, lastUsed: 0,
      ready: options.prepare?.(databaseName) ?? Promise.resolve(),
    };
    entries.set(databaseName, entry);
    // Falhou ao preparar: a próxima requisição tenta de novo do zero.
    entry.ready.catch(() => { if (entries.get(databaseName) === entry) entries.delete(databaseName); });
    return entry;
  }

  return {
    async use(databaseName, work) {
      const entry = open(databaseName);
      entry.inUse += 1;
      entry.lastUsed = ++clock;
      closeLeastUsed();
      try {
        await entry.ready;
        return await work(entry.client);
      } finally {
        entry.inUse -= 1;
      }
    },
    async close(databaseName) {
      const entry = entries.get(databaseName);
      if (!entry) return;
      entries.delete(databaseName);
      await disconnect(entry.client);
    },
    async closeAll() {
      const open = [...entries.values()];
      entries.clear();
      await Promise.all(open.map((entry) => disconnect(entry.client)));
    },
  };
}
