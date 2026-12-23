import { env } from '@/infra/config/env';

/**
 * Endereços dos arquivos enviados. O banco guarda a URL do armazenamento
 * (`MINIO_PUBLIC_URL/bucket/key`), que é privado: quem abre é a rota
 * `/api/files`, depois de conferir sessão, empresa e permissão. As leituras do
 * Prisma já devolvem o endereço da rota (ver `infra/database/prisma.ts`).
 *
 * Camada: infra.
 */
const FILES_ROUTE = '/api/files/';

const storagePrefix = () => `${env.MINIO_PUBLIC_URL}/${env.MINIO_BUCKET}/`;

export const storageUrl = (key: string): string => `${storagePrefix()}${key}`;

const routeUrl = (key: string): string => FILES_ROUTE + key.split('/').map(encodeURIComponent).join('/');

/** Key do objeto a partir da URL gravada ou do endereço da rota; `null` se não for nosso. */
export function keyFromFileUrl(url: string): string | null {
  if (url.startsWith(FILES_ROUTE)) {
    try {
      return decodeURIComponent(url.slice(FILES_ROUTE.length)) || null;
    } catch {
      return null;
    }
  }
  const prefix = storagePrefix();
  return env.MINIO_PUBLIC_URL && url.startsWith(prefix) ? url.slice(prefix.length) || null : null;
}

/** Endereço entregue ao navegador. URL de fora do armazenamento passa sem mudança. */
export function toFileRoute<T extends string | null>(url: T): T {
  const key = url ? keyFromFileUrl(url) : null;
  return (key ? routeUrl(key) : url) as T;
}

/** Troca, no próprio resultado de uma consulta, as URLs do armazenamento pelo endereço da rota. */
export function presentFileUrls<T>(result: T): T {
  if (env.MINIO_PUBLIC_URL) rewrite(result, storagePrefix());
  return result;
}

function rewrite(value: unknown, prefix: string): void {
  if (typeof value !== 'object' || value === null) return;
  // Datas, Decimal e bytes passam direto: só objetos e listas simples têm URLs.
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const item = record[key];
    if (typeof item === 'string') {
      if (item.startsWith(prefix)) record[key] = toFileRoute(item);
    } else rewrite(item, prefix);
  }
}

/** Formas em que a mesma key pode estar gravada no banco. */
export const storedFormsOf = (key: string): string[] => [storageUrl(key), routeUrl(key)];
