import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';

// Recupera a execucao perdida se o container estava parado no dia 5 as 09h.
// A marca em volume persistente impede novas execucoes apos reiniciar.
export function dueMonth(date, lastMonth) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value]));
  const month = `${parts.year}-${parts.month}`;
  const due = Number(parts.day) > 5 || (Number(parts.day) === 5 && Number(parts.hour) >= 9);
  return due && lastMonth !== month ? month : null;
}

export async function syncIndexes(secret, request = fetch) {
  const response = await request('http://iholding-front:3000/api/cron/adjustment-indexes', {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(300000),
  });
  if (!response.ok) throw new Error(`Sincronizacao recusada: HTTP ${response.status}`);
  const result = await response.json();
  if (!result.ok || !Array.isArray(result.companies) || !result.companies.length || result.companies.some(company => company.error)) {
    throw new Error('Sincronizacao incompleta; sera tentada novamente.');
  }
}

// Uma vez por dia (data de Sao Paulo): apaga conversas do assistente vencidas.
export function dueDay(date, lastDay) {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
  return lastDay !== day ? day : null;
}

export async function purgeConversations(secret, request = fetch) {
  const response = await request('http://iholding-front:3000/api/cron/ai-retention', {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(300000),
  });
  if (!response.ok) throw new Error(`Expurgo das conversas recusado: HTTP ${response.status}`);
}

async function readState(file) {
  try {
    return (await readFile(file, 'utf8')).trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.env.CRON_SECRET) throw new Error('Configure CRON_SECRET.');
  const jobs = [
    { name: 'Indices sincronizados', stateFile: '/state/adjustment-indexes-month', due: dueMonth, run: syncIndexes },
    { name: 'Conversas vencidas apagadas', stateFile: '/state/ai-retention-day', due: dueDay, run: purgeConversations },
  ];
  for (const job of jobs) job.last = await readState(job.stateFile);
  console.log('Agendador ativo: indices mensais a partir do dia 5, 09h; conversas do assistente uma vez por dia (America/Sao_Paulo).');
  for (;;) {
    for (const job of jobs) {
      const period = job.due(new Date(), job.last);
      if (!period) continue;
      try {
        await job.run(process.env.CRON_SECRET);
        await writeFile(job.stateFile, period);
        job.last = period;
        console.log(`${job.name}: ${period}`);
      } catch (error) {
        console.error(error.message);
      }
    }
    await setTimeout(60000);
  }
}
