/**
 * Expurgo das conversas do assistente mais antigas que a retenção da empresa.
 * Mesmo esquema das outras rotinas: `Authorization: Bearer $CRON_SECRET`, uma
 * vez por dia. A empresa é resolvida aqui (o agendador não tem sessão).
 */
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/infra/database/prisma';
import { runWithTenant } from '@/infra/database/tenant-context';
import { deleteConversationsOlderThan, findAiSettings } from '@/infra/repositories/prisma-ai-chat-repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_RETENTION_DAYS = 90;

async function handle(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET não configurado no servidor.' }, { status: 503 });
  const provided = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (provided !== secret) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });

  const companies = await prisma.company.findMany({ select: { id: true } });
  let deleted = 0;
  let failed = 0;
  for (const company of companies) {
    try {
      deleted += await runWithTenant(company.id, async () => {
        const days = (await findAiSettings(company.id))?.retention_days ?? DEFAULT_RETENTION_DAYS;
        return deleteConversationsOlderThan(company.id, new Date(Date.now() - days * 86_400_000));
      });
    } catch (error) {
      failed++;
      console.error('[ai-retention] falha', { company: company.id, error: (error as Error)?.name });
    }
  }
  return NextResponse.json({ companies: companies.length, deleted, failed }, { status: failed ? 500 : 200 });
}

export const GET = handle;
export const POST = handle;
