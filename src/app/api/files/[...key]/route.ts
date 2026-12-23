import { S3ServiceException } from '@aws-sdk/client-s3';
import { keyFromFileUrl } from '@/infra/storage/file-url';
import { minioStorage } from '@/infra/storage/minio-storage';
import { resolveFileAccess } from '@/server/queries/file-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const message = (status: number, text: string) => new Response(text, {
  status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

/** Tipos que o navegador exibe sem executar conteúdo; o resto só baixa. */
const INLINE = /^(image|video|audio)\/|^application\/pdf$/;

/** Único caminho dos arquivos enviados até o navegador. Ver `resolveFileAccess`. */
export async function GET(request: Request) {
  const key = keyFromFileUrl(new URL(request.url).pathname);
  if (!key) return message(404, 'Arquivo não encontrado.');
  const access = await resolveFileAccess(key);
  if (access === 'unauthenticated') return message(401, 'Entre no sistema para abrir este arquivo.');
  if (access === 'denied') return message(404, 'Arquivo não encontrado.');

  try {
    const file = await minioStorage.open(key, request.headers.get('range') ?? undefined);
    const type = file.ContentType ?? 'application/octet-stream';
    const headers = new Headers({
      'Content-Type': type,
      'Content-Disposition': INLINE.test(type) ? file.ContentDisposition ?? 'inline' : 'attachment',
      'Cache-Control': access === 'public' ? 'public, max-age=300' : 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      'Accept-Ranges': 'bytes',
      // O leitor de PDF do navegador não abre dentro de sandbox.
      'Content-Security-Policy': type === 'application/pdf'
        ? "frame-ancestors 'self'"
        : "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; frame-ancestors 'self'; sandbox",
    });
    if (access === 'private') headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    if (file.ContentLength !== undefined) headers.set('Content-Length', String(file.ContentLength));
    if (file.ContentRange) headers.set('Content-Range', file.ContentRange);
    return new Response(file.Body?.transformToWebStream(), { status: file.ContentRange ? 206 : 200, headers });
  } catch (error) {
    const status = error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;
    if (status === 404) return message(404, 'Arquivo não encontrado.');
    if (status === 416) return message(416, 'Trecho inválido.');
    console.error('[files] Falha ao ler o armazenamento:', error);
    return message(502, 'Não foi possível abrir o arquivo agora.');
  }
}
